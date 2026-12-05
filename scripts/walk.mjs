// Browser walk: `npm run walk`. Starts Vite, drives headless Chromium through the editor on a fixture
// model, prints PASS/FAIL lines with numbers, exits 1 on any FAIL, and always stops Vite.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { refusedAlignerBytes } from './fixtures/refused-aligner.mjs';
import {
  HEAVY_PLATE_STL, asciiStl, cubeStl, cupStl, heavyPlateFixture, openCubeStl,
} from './walk/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/*
 * THE PROJECT FORMAT VERSION, READ FROM THE SOURCE. This file is plain node and cannot import the
 * TypeScript constant, so it reads it rather than repeating it: `i2` asserted `=== 1` and went red
 * the day the format bumped to 2, which is a check failing on a change it was never about.
 */
const PROJECT_VERSION = Number(/PROJECT_VERSION = (\d+)/.exec(readFileSync(path.join(ROOT, 'src', 'state', 'projectFile.ts'), 'utf8'))?.[1]);
const FIXTURE = path.join(ROOT, 'scripts', 'fixtures', 'knot.stl');
/** A slab standing on its thin edge, for Lay flat (a12); written by `scripts/fixtures/make-slab.mjs`. */
const SLAB_ON_EDGE = path.join(ROOT, 'scripts', 'fixtures', 'slab-on-edge.stl');
/**
 * The aligner the dental sections walk: DENTAL_WALK_FIXTURE when the caller names one (read in place,
 * never copied into the repository), otherwise the approved public reference that ships with the repo.
 * TRAP, 2026-11-26: this used to prefer `samples/case-001/aligner.stl` and, when that was absent, ran
 * NO fixture at all - section `l` vanished and the check count failed, although this comment already
 * promised the public fallback. The samples copy was byte-identical to the public file, so nothing
 * the walk measures changed by dropping it; the samples folders are the owner's to rearrange.
 */
const PUBLIC_ALIGNER = path.join(ROOT, 'docs', 'dental-reference', 'reference-aligner.stl');
const VIEWPORT = { width: 1440, height: 900 };

/**
 * Page script: the levers on what a worker's replies do, and on what the browser accepts. All off by
 * default. They are the condition of §6 of the wiring review: a fault class with no lever is reported
 * `UNPROVEN`, never "skipped", so each lever here exists to retire one of those rows.
 *
 * `window.__meshDelay` holds the MESH worker's replies back that many ms, so the first build can be
 * pressed on while it runs. The reply is swallowed and re-dispatched later: it arrives LATE, once.
 *
 * `window.__replayWorker` is the G2 lever (section `q`): every reply from the worker whose URL
 * contains that substring is dispatched a SECOND time, without the first being swallowed. So the job
 * settles and is then told again that it has settled, which is what a duplicate message from a
 * channel actually looks like. `window.__replayed` counts them.
 *
 * `window.__faultHold` is the other half of a channel's vocabulary, and section `r`'s whole lever:
 * every SETTLING reply (`done`, `error`) from the named worker is swallowed and KEPT, and the walk
 * decides when - and in what order - each one is delivered. Progress replies still arrive, so the
 * fault is "the work finished and this side was never told", not "the worker went quiet".
 *
 *   window.__faultHold = 'analysisWorker'   nothing settles from that worker until released
 *   window.__faultRelease('lifo')           the NEWEST held reply first  -> G3, a reply before its predecessor
 *   window.__faultCrash()                   the worker fails on this side -> G5, far side's answer still held
 *   (never releasing)                       the detector has stopped      -> G7
 *
 * One hold-and-release pair covers three fault classes because all three ask the same question of a
 * channel - of order, of disagreement, of silence. There is deliberately no `fail` or `reorder` mode:
 * holding expresses both, and a lever no probe uses is a dead control wearing safety's clothes.
 *
 * `window.__faultDownload = n` is the G1 lever, and it is not a worker fault at all. The export hands
 * each finished file to the browser in a LOOP of `<a download>.click()` (`useExport.ts`), so the
 * reply has long settled by the time the first file commits; no worker lever can reach the write
 * that follows it. Refusing the n-th download is also not contrived - Chrome blocks multiple
 * automatic downloads from one gesture on its own, which is this fault arriving unbidden.
 *
 * Every lever counts what it did (`__replayed`, `__faultSeen`, `__downloads`), so a probe can prove
 * the fault ARRIVED rather than assume it. An injection test that never injected is the vacuous pass
 * this section exists to avoid.
 */
function faultLevers() {
  const Real = window.Worker;
  window.__meshDelay = 0;
  window.__replayWorker = '';
  window.__replayed = 0;
  window.__faultHold = '';
  window.__faultSeen = 0;
  window.__faultDownload = 0;
  window.__downloads = 0;
  /** Settling replies the hold is keeping, oldest first, each with the worker it has to go back to. */
  const held = [];
  /** Every worker made since load, so `__faultCrash` can reach the ones under test. */
  const live = [];
  const deliver = (entry) => {
    const again = new MessageEvent('message', { data: entry.data });
    again.redelivered = true;
    entry.target.dispatchEvent(again);
  };
  /**
   * Deliver held replies and say how many went: 'lifo' newest first (which is a reply arriving
   * before the one it was supposed to follow), 'fifo' in the order they were produced.
   */
  window.__faultRelease = (order = 'fifo', count = held.length) => {
    const batch = [];
    for (let at = 0; at < count && held.length > 0; at += 1) batch.push(order === 'lifo' ? held.pop() : held.shift());
    for (const entry of batch) deliver(entry);
    return batch.length;
  };
  /** How many settled replies this side has not been told about. */
  window.__faultHeld = () => held.length;
  /** How many Workers the page has made since load: the cheapest number for a leak hunt (W-17). */
  window.__workersMade = () => live.length;
  /*
   * A JOB'S OWN TIMEOUT, BROUGHT FORWARD - the missing condition for a real G5.
   *
   * `WorkerTask` fails a job with `setTimeout(() => this.timeout(job), opts.timeoutMs ?? …)`, and the
   * analysis client asks for TEN MINUTES. A walk cannot wait that out, so `r3` injected the same
   * disagreement as a crash and the review recorded the TIMEOUT itself as UNPROVEN. This retires it:
   * set `window.__longTimerFloorMs` and any timer of a minute or more fires after that instead.
   *
   * A minute is the cut because nothing else in this app waits that long on a timer - the job
   * timeouts (10 min analysis, 5 min import, the build ceiling) are the only ones, so the lever
   * reaches them and nothing else. It is a clamp on the DELAY, never on which callback runs, so the
   * code under test is the same code: `WorkerTask.timeout` -> `restart` -> the job fails as 'timeout'.
   */
  window.__longTimerFloorMs = 0;
  /*
   * INSTALLED ON DEMAND, NEVER AT LOAD, and that is not tidiness - it is a bug this cost a run to
   * find. The first version replaced `window.setTimeout` in this init script, and walk `m4b` went
   * red: the batch's first orient never settled, with no console error. A PURE PASS-THROUGH wrapper
   * did it too, so it is not the clamp's logic - something at page-load time needs `setTimeout` to
   * be the native function, and whatever that is, the walk does not get to break it for the other
   * 170 checks. Installed after the page has loaded, nothing notices.
   *
   * `r5` arms it, uses it, and restores it, and its claim does not rest on the clamp: it asserts the
   * worker's answer was produced and HELD before the timer fires, so "the far side succeeded" is
   * established by the hold, not assumed from the lever.
   */
  const realSetTimeout = window.setTimeout.bind(window);
  window.__slowJobTimers = (ms) => {
    window.__longTimerFloorMs = ms;
    window.setTimeout = (fn, delay, ...rest) => realSetTimeout(fn, ms && delay >= 60000 ? ms : delay, ...rest);
  };
  window.__restoreJobTimers = () => {
    window.__longTimerFloorMs = 0;
    window.setTimeout = realSetTimeout;
  };
  /** The worker fails on THIS side while its answer is still held: the local half of G5. */
  window.__faultCrash = (which = window.__faultHold) => {
    const targets = live.filter((entry) => which && entry.name.includes(which)).map((entry) => entry.ref.deref()).filter(Boolean);
    for (const target of targets) target.dispatchEvent(new ErrorEvent('error', { message: 'worker crashed (injected)' }));
    return targets.length;
  };
  window.Worker = class extends Real {
    constructor(url, options) {
      super(url, options);
      const name = String(url);
      // A WeakRef, so the harness never keeps a terminated worker (and its heap) alive on its own.
      live.push({ name, ref: new WeakRef(this) });
      this.addEventListener('message', (event) => {
        if (event.redelivered) return;
        const reply = event.data;
        const type = reply && typeof reply === 'object' ? reply.type : undefined;
        if (window.__faultHold && name.includes(window.__faultHold) && (type === 'done' || type === 'error')) {
          event.stopImmediatePropagation();
          window.__faultSeen += 1;
          held.push({ target: this, data: reply });
          return;
        }
        if (window.__replayWorker && name.includes(window.__replayWorker)) {
          window.__replayed += 1;
          setTimeout(() => { const again = new MessageEvent('message', { data: reply }); again.redelivered = true; this.dispatchEvent(again); }, 0);
          return;
        }
        if (!name.includes('meshWorker') || !window.__meshDelay) return;
        event.stopImmediatePropagation();
        setTimeout(() => { const again = new MessageEvent('message', { data: reply }); again.redelivered = true; this.dispatchEvent(again); }, window.__meshDelay);
      });
      this.workerName = name;
    }
    /*
     * `window.__faultJobKind` is the per-JOB lever the worker levers above lack: the FIRST run request whose payload
     * kind matches it holds that worker's replies and crashes it 50 ms later - so a fault lands exactly at one job
     * (Auto-gen's placement, after the area is written) and not at whichever reply happens to come first.
     * `window.__faultJobSeen` counts it, so a probe proves the fault arrived.
     */
    postMessage(message, transfer) {
      if (window.__faultJobKind && message && message.type === 'run' && message.payload?.kind === window.__faultJobKind) {
        window.__faultJobKind = undefined;
        window.__faultHold = this.workerName;
        realSetTimeout(() => { window.__faultCrash(this.workerName); window.__faultJobSeen = (window.__faultJobSeen ?? 0) + 1; }, 50);
      }
      return super.postMessage(message, transfer);
    }
  };
  /*
   * The write boundary. Only anchors carrying a `download` are touched, so an ordinary link click is
   * never affected - the lever has to be aimed at the export's write loop and nothing else.
   */
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedClick() {
    if (!this.download) return click.call(this);
    window.__downloads += 1;
    if (window.__faultDownload && window.__downloads >= window.__faultDownload) throw new Error(`download of ${this.download} refused (injected)`);
    return click.call(this);
  };
}

const FIRST_PORT = 5260;

/*
 * WHICH RENDERER THE WALK DRIVES. `--renderer=babylon` appends `?renderer=babylon` to the base URL,
 * and every `page.goto(url)` in this file carries it, so the whole walk runs against that view.
 *
 * THIS IS THE MIGRATION'S ACCEPTANCE TEST, and the reason it is one flag rather than a second walk:
 * the checks are the APP's behaviour -- counts, status lines, what Undo brings back -- and almost
 * none of them care which library drew the pixels. A second file would drift from this one within a
 * week and would prove the two views agree about nothing except what somebody remembered to copy.
 * One file, two runs, the same check set.
 *
 * A BABYLON RUN IS NOT THE THREE.JS GATE AND MUST NEVER BE READ AS ONE. The verdict line names the
 * renderer whenever it is not the default, so a receipt cannot be mistaken for the other run's.
 * `npm run gate` and `CLAUDE.md`'s local gate both mean the default (three.js) run until three.js
 * is gone.
 */
const RENDERERS = ['three', 'babylon'];
const RENDERER = (process.argv.find((arg) => arg.startsWith('--renderer='))?.slice('--renderer='.length) ?? 'three').trim();
if (!RENDERERS.includes(RENDERER)) {
  console.error(`walk: --renderer=${RENDERER} is not one of ${RENDERERS.join(', ')}`);
  process.exit(2);
}



/**
 * Numbers measured on `scripts/fixtures/knot.stl` at 1440x900 with the software GL below. They move
 * only when the support generator or the brush rules change on purpose; update them then.
 */
// Engine 10 (P5.14): 1167 -> 1200 automatic contacts (corner samples kept, geodesic insets, 1 um
// quantising), so the drag, bottom-view and occlusion counts move with them.
// Engine 12 (proximity weld): 1200 -> 1197. The old 1e-4 mm grid weld merged one pair of distinct knot
// vertices (43,595 -> 43,596 vertices, one four-faced edge fewer); placement no longer snaps to 1 um.
/**
 * The numbers this fixture settles on. They are the BUILT supports, not the contacts the scatter proposes: a
 * generate reports the proposed count first (1194 here) and settles on what the mesh built, so every count is
 * read through the driver's `counts()`, which waits for it to stop moving.
 */
const BASE = {
  auto: 429,
  dragSelected: [57, 57, 57],
};

/*
 * NAMED DEBT: THIS FILE IS OVER THREE THOUSAND LINES, and the repo's rule is that past ~1000 the cut
 * is taken rather than named. It is named instead, with the reason and the cut, because this file IS
 * the release gate: a restructure that silently drops a check would be the one defect nothing else
 * here could catch, and it must not ride along with an audit of the app.
 *
 * The cut, when it is taken: `walk()` is already a list of independent `if (runs('<letter>'))`
 * blocks that share only `page`, `url`, `d`, `scratch` and the fixture paths. Each becomes
 * `scripts/walk/<letter>-<name>.mjs` exporting `run(context)`; this file keeps the launcher, the
 * driver, the page helpers, the `--only`/`--locales` parsing and the summary. The section letters
 * are already the natural boundary, which is why the split is mechanical rather than a redesign.
 *
 * WHICH SECTIONS RUN.
 *
 *   npm run walk                 every section, as always
 *   npm run walk -- --only=u,x   the dental sections only
 *   npm run walk -- --renderer=babylon   the whole walk against the Babylon view
 *
 * A full walk takes half an hour, because between its checks it does the app's real work: reading a
 * 374k-triangle aligner, orienting it, scanning every print angle, detecting the area, generating
 * supports - several times over. That is the right price for a release gate and the wrong price for a
 * question, and chasing one failure costs many runs.
 *
 * A FILTERED RUN CAN NEVER BE MISTAKEN FOR A FULL ONE. The sections that ran are named in the summary
 * line, and a filtered run says SOME PASS rather than ALL PASS however green it is. That distinction is
 * the whole reason this is safe to add: the danger of a filter is not that it skips work, it is that
 * someone later reads a green line and believes the walk passed.
 *
 * The section letters are the ones the comments in `walk()` already use: `a` for the plain editor (a-k
 * and i), `u` for the dental flow up to Step 2 on the reference aligner, `x` for Step 3 and finishing,
 * `l` for the same flow against the real case fixture where the machine has one, `s` for the start screen,
 * `m` for the drop and the deck, and `q` and `r` for the deliberate fault injection that turns the
 * wiring walk's gap register from READ into reproduced: `q` for G2 (replay) and G4 (two actors on
 * one scarce resource), `r` for G1 (a write refused after an earlier one committed), G3 (a reply
 * before its predecessor), G5 (the far side succeeded while this side gave up) and G7 (the
 * background job stops).
 */
const ONLY = new Set((process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length) ?? '')
  .split(',').map((name) => name.trim()).filter(Boolean));
/** The sections in the order `walk()` runs them, which is what a resume after a crash walks forward through. */
const SECTION_ORDER = ['a', 'm', 'q', 'r', 'u', 'x', 'l', 's'];
/*
 * A MISTYPED FILTER IS NOT A FILTERED RUN, and until this check existed it looked like a broken app.
 * `--only=g` (g is the THROTTLE PROBE INSIDE section `a`, not a section) matched no section, so the
 * run walked nothing, reached the always-on tail, and reported `FAIL j Terms dialog` - a red about
 * the product, from a typo in a flag. The comment above this one is proud that a filtered run can
 * never be read as a full one; the same care is owed to a filter that names nothing at all.
 *
 * Refused before any work, because the only honest answer to "walk section g" is that there is no
 * such section.
 */
const unknownSections = [...ONLY].filter((name) => !SECTION_ORDER.includes(name));
if (unknownSections.length) {
  console.error(`walk: no such section ${unknownSections.map((name) => `'${name}'`).join(', ')}.`
    + ` The sections are ${SECTION_ORDER.join(', ')} (and \`--probes=\` cuts q and r to one probe).`);
  process.exit(2);
}
/**
 * The sections this pass may run. It is `ONLY` for an ordinary run, and is narrowed by the crash
 * resume at the bottom of this file so the second browser picks up where the dead one stopped.
 */
let active = ONLY;
/** True when `section` is one the caller asked for; with no `--only` every section runs. */
const runs = (section) => active.size === 0 || active.has(section);
/** The section being walked, so a crash can say which one died and the resume knows where to start. */
let currentSection = '';
/*
 * AND WITHIN THE FAULT-INJECTION SECTIONS, ONE PROBE AT A TIME.
 *
 *   npm run walk -- --only=q                 all six probes, about eight minutes
 *   npm run walk -- --only=q --probes=q6     one probe, about thirty seconds
 *   npm run walk -- --only=r --probes=r2     the same, in the second pass
 *
 * `--only` cut a full walk to a section and that saved a day; this cuts a section to a probe, for
 * the same reason and with the same danger. q1 and q2 are one group because q2 reads the world q1
 * made. The names that ran are printed, and a filtered run can never be read as the whole section.
 *
 * It exists because iterating on ONE fault cost eight minutes a turn, almost all of it q1's
 * 3.19M-triangle read - and a diagnosis that costs eight minutes a question gets guessed at instead.
 */
const PROBES = new Set((process.argv.find((arg) => arg.startsWith('--probes='))?.slice('--probes='.length) ?? '')
  .split(',').map((name) => name.trim()).filter(Boolean));
/*
 * Every probe name this run was ASKED about, so a name nobody recognises cannot pass silently.
 * `--probes=q9` would otherwise run no probe at all and report `ALL PASS (0 checks)` - a green that
 * means nothing, which this walk treats as more dangerous than a red that means the machine. There is
 * no registry of probe names to validate against up front (each section asks for its own), so the
 * question is answered at the end instead: a requested name never asked about does not exist.
 */
const probesAsked = new Set();
const probes = (name) => {
  probesAsked.add(name);
  return PROBES.size === 0 || PROBES.has(name);
};
/*
 * The locale pass, by flag as well as by env var. `WALK_LOCALES=…` works on a POSIX shell and not
 * in an npm script on Windows, so `--locales=en,ja,zh-Hant` is the portable form and is what
 * `npm run walk:locales` uses. Same shape as `--only=` above; no new dependency.
 */
const LOCALES = process.argv.find((arg) => arg.startsWith('--locales='))?.slice('--locales='.length)
  ?? process.env.WALK_LOCALES;

/*
 * A BRUSH IS NOT A TRANSACTION.
 *
 * Paint and Erase both ADD stamps (`dental/stamps/add`): erasing does not delete the stamp painting left,
 * it lays an opposing one over it. So dragging back over "the same place" is a second freehand drag, it
 * samples the surface at slightly different points, and it can leave a sliver of area behind - worth a tip
 * or two. That is the tool working as designed, not a fault.
 *
 * The erase checks therefore ask that erasing UNDOES THE PAINTING - the count comes back down, and down
 * past what the painting added - and not that it lands on the exact digit it started from, which a
 * freehand brush cannot promise. Asking for the digit is how both checks came to fail on a difference of
 * one while erase was plainly working.
 */
const ERASE_RESIDUE = 2;

/*
 * THE WAY ON FROM STEP 3. The flow ends at its own export rather than handing back the workspace
 * (FLOW_END, src/scenes/sceneMap.ts), so the primary there reads Export STL instead of OK. Set
 * FLOW_END back to 'bench' and this becomes 'OK' again - it is one name in one place for exactly
 * that reason, since five checks across three sections press it.
 */
const WAY_ON = 'Export STL';

const results = [];
/*
 * Checks a complete run deliberately did NOT register, because their precondition was not met.
 *
 * A conditional check is not drift, and the count guard at the foot of this file cannot tell the
 * two apart on its own: it saw 187 of 188 on 2026-11-14 and reported drift when the truth was one
 * designed skip. So a skip is COUNTED and the guard checks `ran + skipped`. An unexplained
 * shortfall still fails; an explained one does not.
 *
 * No check increments this today -- the one that did (`g`) has been retired. It is kept because the
 * next conditional check will need it, and because a guard that only tolerates what it has already
 * seen is a guard that fails the first honest skip.
 */
let skippedByDesign = 0;
/**
 * WHAT AUTO-GEN BUILT, carried from section `m` to section `x` so the two can be compared.
 *
 * This is the parity proof the auto-gen pipeline exists for: both paths call the same stage
 * decisions (`src/dental/stages.ts`), and the only way to show that holds END TO END is to put the
 * same model through both and compare what comes out. A node test cannot - the editor's path is a
 * hook driving screens - and neither section can do it alone, because `m` never walks the steps and
 * `x` never passes the deck. Sections run in `SECTION_ORDER`, and `m` runs before `x`.
 *
 * `undefined` means section `m` did not run (a filtered walk), and the check says so rather than
 * comparing against nothing.
 */
let autoGenTally;
const started = Date.now();
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` | ${detail}` : ''}`);
  shotOf(name);
}

/*
 * WALK_SHOTS=<folder>: one screenshot at the first check of each numbered step (a1, u5, ...) - every journey
 * of the app as the operator sees it, for a UX review (owner, 2026-11-20: "a holistic UX workflow
 * review"). Off unless asked for; fire-and-forget, so it never changes what a check measures, and a
 * failed screenshot is a note, never a FAIL.
 */
let shotPage = null;
const shotSections = new Set();
function shotOf(name) {
  const folder = process.env.WALK_SHOTS;
  const section = /^([a-z]+\d+)/.exec(name)?.[1]; // one per numbered check: u1, u2, ... - a step each
  if (!folder || !shotPage || !section || shotSections.has(section)) return;
  shotSections.add(section);
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name.split(' ')[0]}.png`);
  shotPage.screenshot({ path: file }).catch((error) => note(`WALK_SHOTS: ${file} not taken (${error.message.split('\n')[0]})`));
}
const note = (text) => console.log(`     ${text}`);

/**
 * A SLOWER MACHINE NEEDS LONGER BEFORE IT CALLS SOMETHING STUCK, on EVERY page this walk opens.
 *
 * Playwright's 30-second default is generous here and not on a shared runner rendering through
 * SwiftShader, where the same work runs several times slower: one sharded CI run lost 80 PASSING
 * checks to a `page.screenshot` that timed out, which says nothing about the app. A longer default
 * only changes how long a FAILURE takes to be declared - a passing call returns when it returns - so
 * it costs nothing when things work and stops the gate inventing failures when the box is slow.
 *
 * SHARED BECAUSE IT WAS MISSED ONCE. That fix went on the main walk's page and not on `walkLocale`'s,
 * which opens its own context; on 2026-11-09 the locale pass timed out a screenshot at the 30 s
 * default it had never stopped using, went red with all 39 of its checks passing, and SKIPPED the
 * Pages deploy. One function, called wherever a page is made, so a third page cannot miss it.
 */
/*
 * CI IS SEVERAL TIMES SLOWER THAN A WORKSTATION, so it waits four times as long before calling
 * anything stuck. A shared runner renders through SwiftShader.
 *
 * THE RULE FOR CALL SITES, written here because breaking it costs a false red on someone else's
 * commit: a wait for a state the app ALWAYS reaches takes NO explicit timeout, so it inherits the
 * 120 s. An explicit timeout is an opt-OUT of that, and is only correct when the short wait is the
 * point -- a transient that is gone within seconds, or a `.catch(() => {})` probe for something
 * that may legitimately be absent.
 *
 * Five call sites had it backwards (2026-11-14) and capped deterministic waits at 30 s and 20 s,
 * below Playwright's own default. One of them failed the `m,q` shard twice, the second time on a
 * DOCUMENTATION-ONLY commit -- a red that said nothing about the code it was testing. Roughly fifty
 * other call sites carry explicit timeouts of 60 s and above, which have not misfired; they are
 * left alone rather than swept, and this note is the rule a new one should be judged against.
 */
const forSlowMachines = (page) => { if (process.env.CI) page.setDefaultTimeout(120000); };

async function freePort(from) {
  for (let port = from; port < from + 40; port += 1) {
    const free = await new Promise((resolve) => {
      const server = createServer().once('error', () => resolve(false)).once('listening', () => server.close(() => resolve(true)));
      server.listen(port, '127.0.0.1');
    });
    if (free) return port;
  }
  throw new Error(`no free port from ${from}`);
}

function startVite(port) {
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [vite, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  child.exited = new Promise((resolve) => child.once('exit', resolve));
  return child;
}

function stopVite(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* already gone */ }
}

async function waitFor(url, child) {
  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) throw new Error('Vite exited before it served');
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Vite did not serve in 60 s');
}

/** The newest Chromium that Playwright installed, when the one this playwright-core expects is missing. */
function installedChromium() {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH ?? (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright') : path.join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright'));
  if (!existsSync(base)) return undefined;
  const exe = process.platform === 'win32' ? 'chrome-win64/chrome.exe' : process.platform === 'darwin' ? 'chrome-mac/Chromium.app/Contents/MacOS/Chromium' : 'chrome-linux/chrome';
  return readdirSync(base).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])).map((name) => path.join(base, name, exe)).find(existsSync);
}

/** Whether a request or websocket URL goes off this machine (http, https, ws, wss to anything but loopback). */
function leavesMachine(url) {
  const u = new URL(url);
  return /^(https?|wss?):$/.test(u.protocol) && !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
}

async function launch() {
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  // WALK_CHROMIUM names a browser to use; otherwise Playwright's own install is tried, then the newest one on disk.
  if (process.env.WALK_CHROMIUM) return chromium.launch({ headless: true, executablePath: process.env.WALK_CHROMIUM, args });
  try {
    return await chromium.launch({ headless: true, args });
  } catch (error) {
    const executablePath = installedChromium();
    if (!executablePath) {
      throw new Error(`No Chromium for Playwright. Run: npx playwright-core install chromium\n${error.message.split('\n')[0]}`);
    }
    return chromium.launch({ headless: true, executablePath, args });
  }
}

/** The start screen (docs/ROADMAP.md ST) is the first thing the app shows: "Any model" opens the empty editor the scenarios below begin in. */
/**
 * OUT OF THE DENTAL SCREENS TO THE BENCH.
 *
 * It was the header's Exit until 2026-11-29, when the key left the dental screens (UX sweep, plan row R7 /
 * Fable's P5a): a third way out beside Done and Discard, which removed the file's supports, was the "did I just
 * lose my edits?" the owner named. The way out is now the step card's x to Your files - which KEEPS the file's
 * progress - and the bench's door from there is the deck's Back, then Any model. Taking a file's supports off is
 * the deck's Remove supports (walk m12e, x18b2), not a side effect of leaving.
 *
 * The deck may be skipped: with no file on it the x lands on the start screen itself.
 */
async function leaveToBench(page) {
  await page.locator('[data-ui="step-close"]').click();
  await page.waitForSelector('[data-ui="items-back"], [data-ui="start-any-model"]', { timeout: 20000 });
  const back = page.locator('[data-ui="items-back"]');
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.locator('[data-ui="start-any-model"]').click();
  await page.waitForSelector('.workspace');
}

/**
 * ANSWER THE CASE'S PURPOSE QUESTION ON THE DECK.
 *
 * It was `page.getByRole('button', { name: 'Aligner' }).click()` on the start screen until
 * 2026-11-18. Three rulings moved it in one day: onto the deck (one destination), from three big
 * keys to a dense dropdown (*"it wont make sense to keep the buttons above if u showed the deck"*),
 * and then from a case-level question to a per-FILE answer (*"each file has a category and type, but
 * it ask me what i am making for all files, which is wrong"*). So this now drives `Set all`, which
 * is the convenience that names every row at once. The big keys still exist on the ENTRY screen and
 * section `s` still reads them there.
 */
/*
 * THE ALIGNER THE APP STARTS ON (2026-11-30): the saved "Generic" type - the owner's single aligner profile, density 1,
 * a renamed copy of the engine's `reference-aligner` (`src/dentalTypes/appDefaults.ts`). The category's option is named
 * by the type it starts on, so this is the id the walk presses. Density 1.5 was tried first and this walk is what showed
 * it loses the reference aligner's stable print angle (f1-f5); round 22 kept density 1 until that is proved otherwise.
 */
const ALIGNER_TYPE_ID = 'aligner-generic';

async function answerCase(page, profileId = ALIGNER_TYPE_ID) {
  await page.waitForSelector('.items-page', { timeout: 120000 });
  /*
   * IT IS A LISTBOX NOW, NOT A SELECT. The category control became a hand-built menu on 2026-11-18
   * so its list could carry the category pictures, which a native `<select>` popup cannot draw. So
   * this presses the key and then the option, rather than calling `selectOption`.
   */
  const pick = async (ui) => {
    await page.locator(`[data-ui="${ui}-key"]`).click();
    await page.locator(`[data-ui="${ui}-option-${profileId}"]`).click();
  };
  /*
   * SET ALL ONLY EXISTS FOR MORE THAN ONE ROW, and a drop where every file was refused has NO rows
   * at all. Waiting on one control hung the walk for 120 s at `m6` and took the remaining 149 checks
   * with it - a helper that assumes a control is a check that fails for a reason that is not about
   * the app. So this names whatever is there: Set all when the case has one, each row otherwise, and
   * nothing at all when nothing arrived.
   */
  const rows = await page.locator('[data-ui^="items-purpose-"][data-ui$="-category"]').all();
  for (const row of rows) {
    const ui = await row.getAttribute('data-ui');
    if (ui) await pick(ui);
  }
  return undefined;
}

async function enterEditor(page) {
  await page.getByRole('button', { name: 'Any model', exact: true }).click();
  await page.waitForSelector('.workspace');
}

// ---- page helpers -----------------------------------------------------------------------------

/** Runs in the page: the React props of the viewport (selection, built support meshes) and of the scene owner. */
function readProps() {
  const root = document.getElementById('root');
  const key = Object.keys(root).find((k) => k.startsWith('__reactContainer'));
  const stack = [root[key].stateNode?.current ?? root[key]];
  const out = {};
  while (stack.length) {
    const fiber = stack.pop();
    if (!fiber) continue;
    const p = fiber.memoizedProps;
    if (p && typeof p === 'object' && 'supportMeshes' in p) {
      if ('selection' in p) out.selection = [...p.selection].sort();
      if ('scene' in p) out.scene = p.scene;
      out.meshes = p.supportMeshes;
      if ('unitTint' in p) out.tint = p.unitTint;
    }
    if (fiber.child) stack.push(fiber.child);
    if (fiber.sibling) stack.push(fiber.sibling);
  }
  const hash = (ids) => { let h = 2166136261; for (const ch of ids.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h.toString(16); };
  const mesh = out.meshes ? [...out.meshes.values()][0] : undefined;
  const unit = out.scene?.units?.[0];
  const active = out.scene?.units?.find((candidate) => candidate.id === out.scene.activeUnitId);
  const drawn = mesh ? new Set(mesh.components.map((c) => c.contactId).filter(Boolean)) : new Set();
  return {
    selected: out.selection?.length ?? -1,
    // The ids, not just how many. A count cannot tell "the same supports, still selected" from
    // "two hundred supports this line never crosses", and on 2026-11-14 that difference was the
    // whole question: a throttled stroke reported 251 where the line reaches about 56.
    selectedIds: out.selection ? [...out.selection] : [],
    hash: out.selection ? hash(out.selection) : '',
    tris: mesh ? mesh.indices.length / 3 : -1,
    drawn: drawn.size,
    // Faces under the viewport's face tint (the Lay flat preview, a denture's add-ons); 0 with no tint.
    tinted: out.tint ? out.tint.mask.reduce((sum, on) => sum + on, 0) : 0,
    dropped: mesh ? mesh.dropped.length : -1,
    droppedDrawn: mesh ? mesh.dropped.filter((id) => drawn.has(id)).length : -1,
    islands: mesh?.islands ? (mesh.islands.status === 'ok' ? { resolved: mesh.islands.islands.filter((i) => i.status === 'resolved').length, unresolved: mesh.islands.islands.filter((i) => i.status === 'unresolved').length, manualOnly: mesh.islands.islands.filter((i) => i.status === 'manual-only').length } : 'inconclusive') : undefined,
    dentalReviewGap: mesh?.dentalRimCoverage?.opening.reviewGapMm ?? -1,
    dentalNeedsReview: mesh?.dentalRimCoverage?.needsReview ?? null,
    customised: unit ? Object.keys(unit.contactSettings).length : -1,
    activeRotation: active ? [...active.transform.rotation] : undefined,
    active: out.scene?.activeUnitId,
    first: unit?.id,
    point: unit?.settings?.pointDiameter,
    zones: unit ? unit.zones.length : -1,
    dentalBoundary: unit?.dental?.rim.boundaryKind ?? '',
    dentalKind: unit?.dental?.kind ?? '',
    activeDental: active?.dental ? { kind: active.dental.kind ?? 'legacy', origin: active.dental.origin ?? '', stamps: active.dental.stamps.length,
      tuning: active.dental.tuning, faces: active.dental.region?.contactFaces?.reduce((sum, face) => sum + face, 0) ?? -1,
      tips: hash((active.dental.region?.contacts ?? []).map((contact) => String(contact.face))) } : undefined,
    dentalStamps: unit?.dental?.stamps.length ?? -1,
    dentalFaces: unit?.dental?.kind === 'two-contour' ? unit.dental.region.contactFaces?.reduce((sum, face) => sum + face, 0) ?? -1 : -1,
    dentalContacts: unit?.dental?.kind === 'two-contour' ? unit.dental.region.contacts?.length ?? -1 : -1,
    dentalTuning: unit?.dental?.kind === 'two-contour' ? unit.dental.tuning : undefined,
    ids: out.selection ?? [],
    units: (out.scene?.units ?? []).map((u) => ({ id: u.id, label: u.settings?.labelText ?? '', supports: Boolean(u.supports), dental: Boolean(u.dental), pos: [...u.transform.position], manual: u.manual.length, deleted: u.deleted.length, lastManual: u.manual.length ? u.manual[u.manual.length - 1].position.map((v) => Math.round(v * 1000) / 1000) : null,
      // The id as well as the spot: a selection that follows a move onto an id the scene does not
      // actually hold would look right in every count and cost the operator a click per nudge.
      lastManualId: u.manual.length ? u.manual[u.manual.length - 1].id : null })),
  };
}


/**
 * How many pixels of the 3D view are within `tolerance` of `hex`, and where they sit.
 *
 * THE ONLY HONEST WAY TO ASK WHETHER THE OPERATOR CAN SEE SOMETHING. The viewport's overlays are
 * three.js objects in r3f's own fiber tree, which `readProps` cannot reach (it walks the react-dom
 * tree under #root), and the GL canvas is made without `preserveDrawingBuffer`, so the page cannot
 * read its own pixels back. Playwright's screenshot goes through the compositor, which DOES capture
 * WebGL - so the shot is taken here and handed back to Chromium to decode, where `createImageBitmap`
 * and an OffscreenCanvas do the work no dependency here would otherwise do.
 *
 * `without` names DOM elements lying OVER the canvas whose boxes are skipped, because a screenshot
 * of the canvas catches whatever the page composites on top of it. The scene legend is the reason
 * this exists: it shows a swatch of the rim colour a few pixels wide, which would answer "can the
 * operator see the rim on the model" with the legend that merely names it.
 *
 * Returns the count and the hits' bounding box in image pixels, so a check can say the colour is
 * present AND roughly where.
 */
async function canvasColour(page, hex, { tolerance = 26, without = [] } = {}) {
  const shot = await page.locator('canvas').first().screenshot();
  return page.evaluate(async ({ png, hex, tolerance, without }) => {
    const bitmap = await createImageBitmap(await (await fetch(png)).blob());
    const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = surface.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    // CSS pixels to image pixels: the shot is the canvas's own box, at whatever scale it came back.
    const frame = document.querySelector('canvas').getBoundingClientRect();
    const scale = bitmap.width / frame.width;
    const masks = without.flatMap((selector) => [...document.querySelectorAll(selector)].map((node) => {
      const box = node.getBoundingClientRect();
      return [(box.left - frame.left) * scale, (box.top - frame.top) * scale,
        (box.right - frame.left) * scale, (box.bottom - frame.top) * scale];
    }));
    const want = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    let count = 0, left = Infinity, top = Infinity, right = -1, bottom = -1;
    for (let at = 0; at < data.length; at += 4) {
      if (Math.abs(data[at] - want[0]) > tolerance || Math.abs(data[at + 1] - want[1]) > tolerance
        || Math.abs(data[at + 2] - want[2]) > tolerance) continue;
      const pixel = at / 4, x = pixel % bitmap.width, y = Math.floor(pixel / bitmap.width);
      if (masks.some((box) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3])) continue;
      count += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    return { count, box: count ? [left, top, right, bottom] : null, width: bitmap.width, height: bitmap.height, masked: masks.length };
  }, { png: `data:image/png;base64,${shot.toString('base64')}`, hex, tolerance, without });
}

/** A viewport colour as the page's tokens hold it right now, so a token edit moves the check with it. */
const sceneToken = (page, token) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), token);

/** Waits until Step 2's tip preview is ready again after an edit (no "Updating" or "Finding" note, tips counted). */
async function previewReady(page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
  /*
   * Waits on the TIP COUNT ITSELF, by its name. This used to wait for any digit to turn up in an
   * `.edit-note`, which worked only because the count was written inside a sentence there; when the count
   * became a readout of its own the notes held no digits at all and this waited out its full two minutes.
   * A named element is the thing to wait on - the words around it are free to change.
   */
  await page.waitForFunction(() => !/Updating support area|Finding safe/.test(document.body.innerText)
    && Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 120000 });
}

/**
 * Step 2, Add: orbits the view from below to look down on the aligner (a vertical drag across empty
 * canvas), then clicks a grid of spots until one answers with `expected` (the "faces up" line).
 * Every tip added on the way, the one with the warning too, is undone. Returns what was seen.
 */
async function addOnUpFacingSpot(page, expected) {
  const idle = (ms) => page.evaluate((span) => new Promise((resolve) => setTimeout(resolve, span)), ms);
  const box = await page.locator('canvas').first().boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  const manual = async () => (await page.evaluate(readProps)).units[0]?.manual ?? -1;
  const status = () => page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
  const tried = [];
  /*
   * WHERE THE EMPTY CANVAS IS, ASKED RATHER THAN ASSUMED.
   *
   * This used to turn the view by dragging down the right edge at x = 0.97, which was empty canvas when the
   * edit bar was a strip across the top. The dental dock is a COLUMN on the right now, so that drag lands
   * on the panel, the view never turns, and this hunts for an up-facing spot from a camera that cannot see
   * one - failing with a list of spots that all took a tip and never a warning.
   *
   * So the page is asked: walk in from the left and take the first line where the top element under the
   * pointer is the canvas itself. That holds whatever the docks are doing, at any window size.
   */
  const orbitX = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const box = canvas.getBoundingClientRect();
    for (const fx of [0.24, 0.28, 0.22, 0.32, 0.2, 0.36, 0.75, 0.7]) {
      const x = box.x + box.width * fx;
      const clear = [0.45, 0.6, 0.75].every((fy) => document.elementFromPoint(x, box.y + box.height * fy) === canvas);
      if (clear) return fx;
    }
    return 0.24;
  });
  // The first drag turns the view one way; if it was already there, the second turns it the other way.
  for (const [from, to] of [[0.4, 0.85], [0.85, 0.4]]) {
  for (let sweep = 0; sweep < 2; sweep += 1) {
    await page.mouse.move(...at(orbitX, from));
    await page.mouse.down();
    for (let k = 0; k <= 20; k += 1) await page.mouse.move(...at(orbitX, from + (to - from) * k / 20));
    await page.mouse.up();
  }
  await idle(1000);
  for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      await previewReady(page);
      const was = await manual();
      await page.mouse.click(...at(fx, fy));
      await idle(700);
      const line = await status();
      const now = await manual();
      tried.push(`${fx},${fy}:${now > was ? 'added' : 'none'}`);
      if (now > was) {
        await page.keyboard.press('Control+z');
        for (let wait = 0; wait < 20 && (await manual()) !== was; wait += 1) await idle(300);
      }
      if (line === expected) return { found: true, added: now > was, status: line, tried };
    }
  }
  }
  return { found: false, added: false, status: await status(), tried };
}

/** One Chromium page with the helpers the checks share. */
function makeDriver(page) {
  const idle = (ms) => page.evaluate((span) => new Promise((resolve) => setTimeout(resolve, span)), ms);
  const props = () => page.evaluate(readProps);
  const footer = () => page.evaluate(() => document.querySelector('footer')?.innerText ?? '');
  const status = () => page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
  const readCounts = async () => {
    const match = (await footer()).match(/([\d,]+) automatic, ([\d,]+) manual, ([\d,]+) removed/);
    const n = (i) => (match ? Number(match[i].replace(/,/g, '')) : -1);
    return { auto: n(1), manual: n(2), removed: n(3) };
  };
  /**
   * The footer counts once they have STOPPED MOVING. A generate first reports every contact the scatter
   * proposed and then settles on the supports the mesh actually built, which for this fixture is a third of
   * them; a count read between the two is a real number that is not the answer, and a baseline taken there
   * flaps. Everything that asserts on a count goes through here.
   */
  const counts = async () => {
    let last = await readCounts();
    let same = 0;
    const t0 = Date.now();
    while (same < 4) {
      if (Date.now() - t0 > 120000) throw new Error(`counts never settled (last ${JSON.stringify(last)})`);
      await idle(500);
      const now = await readCounts();
      same = now.auto === last.auto && now.manual === last.manual && now.removed === last.removed ? same + 1 : 0;
      last = now;
    }
    return last;
  };
  const quiet = () => page.waitForFunction(() => !!document.querySelector('.job-activity')?.hidden, null, { timeout: 300000 });
  /** Waits until the selection stops changing (a queued stroke drained). */
  const settle = async () => {
    let last = '';
    let same = 0;
    const t0 = Date.now();
    while (same < 5) {
      if (Date.now() - t0 > 180000) throw new Error('selection never settled');
      await idle(400);
      const p = await props();
      const s = `${p.selected}#${p.hash}`;
      same = s === last ? same + 1 : 0;
      last = s;
    }
    return props();
  };
  const settled = async () => { await idle(1000); await quiet(); await idle(400); };
  const button = (name, exact = true) => page.getByRole('button', { name, exact }).first();
  /**
   * One of the four edit tools (round 42) by its `data-ui` name: add, remove, select, drag. By name and not by
   * word, because "Select" is both a tool and a choice of the Drag over switch. `:visible` because the bench's
   * overlay and a dental step's panel can both hold the switch.
   */
  const tool = (name) => page.locator(`[data-ui="edit-tool-${name}"]:visible`).first();
  /** The Drag over tool's own Select | Unselect switch. */
  const dragChoice = (name) => page.getByRole('group', { name: 'Dragging over supports' }).getByRole('button', { name, exact: true }).first();
  /**
   * Strokes across the canvas until one selects something, and returns what it selected. Each line
   * is a different height and width, so between them they cross the model wherever it sits and
   * whatever shape it is. Throws when every line comes up empty, which is a real failure.
   */
  /**
   * Paints a no-support zone ON the model and returns how many strokes landed. A zone only paints where
   * the model is under the pointer, and supports attach UNDERNEATH (the app tells the user exactly that in
   * Step 2), so this works from Bottom view and hunts for a spot that registers on the unit's own zone
   * count - which moves the moment a stroke lands, unlike the badge, which waits for a rebuild.
   */
  const paintZoneOnModel = async () => {
    await zonesButton().click();
    await idle(800);
    await button('Bottom view').click();
    await idle(1500);
    const zones = async () => (await props()).zones;
    const before = await zones();
    hunt: for (const fy of [0.42, 0.48, 0.36, 0.54, 0.30, 0.60, 0.66, 0.72]) {
      for (const fx of [0.36, 0.48, 0.60, 0.30, 0.66, 0.24, 0.72]) {
        await stroke([fx - 0.04, fy], [fx + 0.04, fy], 10);
        await idle(250);
        if ((await zones()) > before) {
          // It lands here: paint a cross around it, so the zone covers enough supports to assert on.
          for (const dy of [-0.06, -0.03, 0, 0.03, 0.06]) { await stroke([fx - 0.10, fy + dy], [fx + 0.10, fy + dy], 20); await idle(200); }
          break hunt;
        }
      }
    }
    await quiet();
    return (await zones()) - before;
  };

  /*
   * Finds a sweep line that actually crosses supports, and LEAVES WHAT IT SELECTED SELECTED.
   *
   * THE CONTRACT, because getting it wrong cost a check its life. On success this returns
   * immediately with its own selection live, and on each miss it clicks `Clear selection`. So the
   * state afterwards is "whatever the line that worked picked up" -- which is exactly what the
   * three callers below want, since each consumes `.selected` or deletes what is selected.
   *
   * A CALLER THAT RE-STROKES `.line` AND MEASURES AGAIN IS MEASURING THIS RESIDUE PLUS ITS OWN
   * STROKE. The retired `g` did that and produced 55, 251 and 0 on three identical runs before
   * anyone realised the baseline was never the line's own count. If you need a clean measurement
   * of one line, clear first and ASSERT the selection is empty before you stroke -- do not assume
   * the clear landed.
   */
  const strokeUntilSelected = async (want = 3) => {
    const lines = [
      [[0.30, 0.50], [0.72, 0.50]], [[0.30, 0.42], [0.72, 0.42]], [[0.30, 0.58], [0.72, 0.58]],
      [[0.30, 0.35], [0.72, 0.35]], [[0.30, 0.65], [0.72, 0.65]], [[0.20, 0.50], [0.80, 0.50]],
      [[0.25, 0.30], [0.75, 0.70]], [[0.25, 0.70], [0.75, 0.30]],
    ];
    let best = { line: undefined, selected: 0 };
    for (const [from, to] of lines) {
      await stroke(from, to, 30);
      const picked = await settle();
      // `line` is reported so a caller can REUSE the line that worked. `g` needs that: it strokes
      // the same line twice (unthrottled, then throttled) and the comparison is only meaningful if
      // both land on supports. Additive, so every existing caller that reads `.selected` is
      // unaffected.
      if (picked.selected >= want) return { ...picked, line: [from, to] };
      if (picked.selected > best.selected) best = { line: [from, to], selected: picked.selected };
      // A SWALLOWED CLEAR POISONS THE NEXT ITERATION'S COUNT, so a failure is said out loud rather
      // than hidden. It is still not fatal -- the search can carry on and the caller may not care --
      // but a reader chasing a strange count needs to know this happened.
      await button('Clear selection').click({ timeout: 3000 })
        .catch((err) => note(`strokeUntilSelected: Clear selection failed between candidate lines (${err?.message ?? err}); the next line's count includes what this one left`));
      await idle(300);
    }
    if (!best.line) throw new Error('no stroke over the canvas selected a single support');
    // None reached `want`, so take the best line again and keep what it picks up.
    await stroke(best.line[0], best.line[1], 30);
    return { ...(await settle()), line: best.line };
  };
  const editButton = () => page.locator('.panel.left .mode-button').locator('xpath=preceding-sibling::button[1]');
  const zonesButton = () => page.locator('aside.left h3', { hasText: /^Modes$/ }).locator('xpath=..').locator('button').nth(1);
  let box;
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  const stroke = async (from, to, moves, { button: which, pace } = {}) => {
    await page.mouse.move(...at(...from));
    await idle(200);
    await page.mouse.down({ button: which ?? 'left' });
    for (let i = 0; i <= moves; i += 1) {
      await page.mouse.move(...at(from[0] + (to[0] - from[0]) * i / moves, from[1] + (to[1] - from[1]) * i / moves));
      // `pace` spaces the moves out, for a caller that needs the app to see the moves arrive one at
      // a time rather than as a burst. Sent as fast as the driver can send them, moves can be
      // coalesced or dropped and the stroke then selects less than the line it swept, or nothing.
      // (The CPU-throttle race this used to serve was retired on 2026-11-14 - see section g's note
      // - but the pacing is still the honest way to make a stroke arrive as a stroke.)
      if (pace) await idle(pace);
    }
    await page.mouse.up({ button: which ?? 'left' });
  };
  return {
    page, idle, props, footer, status, counts, quiet, settle, settled, button, tool, dragChoice, editButton, zonesButton, stroke, strokeUntilSelected, paintZoneOnModel,
    async measureCanvas() { box = await page.locator('canvas').first().boundingBox(); },
    at,
    /** Generates the supports; with `whileBuilding`, presses Drag over in the window where the first build is still running. */
    async generate(url, whileBuilding) {
      await page.goto(url);
      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', FIXTURE);
      await page.waitForFunction(() => document.body.innerText.includes('knot'), null, { timeout: 60000 });
      if (whileBuilding) await page.evaluate(() => { window.__meshDelay = 8000; });
      await page.locator('.panel.left .primary').first().click();
      if (whileBuilding) {
        await this.measureCanvas();
        await page.waitForFunction(() => document.querySelector('footer .building'), null, { polling: 'raf', timeout: 240000 });
        const reached = await page.evaluate(async () => {
          const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          // textContent, not innerText: innerText is the PAINTED text, and the theme uppercases a tool key, so an
          // exact match on innerText misses without saying so - the tool then stays on Add supports and the press
          // below adds a support instead of asking an empty Drag over what it hit.
          const press = (name) => {
            const button = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().toLowerCase() === name.toLowerCase());
            button?.click();
            return !!button;
          };
          document.querySelector('.panel.left .mode-button').previousElementSibling.click();
          await pause(150);
          press('Drag over');
          await pause(250);
          // Drag over really is the engaged tool: otherwise the check below would read the status of something else.
          return [...document.querySelectorAll('.edit-bar button[aria-pressed="true"]')]
            .some((b) => (b.textContent ?? '').trim().toLowerCase() === 'drag over');
        });
        await page.mouse.move(...this.at(0.5, 0.5));
        await page.mouse.down();
        await page.mouse.up();
        whileBuilding({ reached, status: await this.status(), building: await page.evaluate(() => !!document.querySelector('footer .building')) });
        await page.evaluate(() => { window.__meshDelay = 0; });
        await this.quiet();
        await this.idle(800);
        await this.exitMode();
      }
      await page.waitForFunction(() => /[1-9][\d,]* automatic/.test(document.querySelector('footer')?.innerText ?? '') && ![...document.querySelectorAll('button')].some((b) => /Generating/.test(b.innerText)), null, { timeout: 240000 });
      await quiet();
      await idle(800);
      // The number above is the proposed one; wait for the built one before anyone reads it.
      await this.counts();
      await this.measureCanvas();
    },
    async enterDragOver() {
      await editButton().click();
      await tool('drag').click();
      await dragChoice('Select').click();
      await idle(2500);
    },
    async exitMode() {
      await page.locator('.edit-done').click();
      await idle(600);
    },
  };
}

/**
 * The sentences a deck row shows while it has NOT decided yet (`src/items/detectState.ts`).
 *
 * They exist because of W-03: a queued row used to draw the same blank as a row the batch had never
 * heard of, so "waiting its turn" and "nothing is happening here" were one picture. Giving it words
 * fixed the screen and broke a CHECK - `m4b` waited for every row to carry non-empty text, which had
 * meant "settled" only for as long as a pending row said nothing. It passed on an idle machine
 * because the batch beat the read, and failed in a full walk because it did not.
 */
/*
 * The row shows a CHIP now, not a sentence (2026-11-18, *"as simple as a game interface"*): a row
 * being worked on reads "Checking…", and a row merely queued reads NOTHING at all - the footer
 * counts those once for the whole case. Empty text is already refused by `rowsSettled` below, so
 * "waiting" needs no pattern of its own; what still needs one is the row in flight.
 *
 * "Checking…" WITH ITS ELLIPSIS, not the bare word (2026-11-30): since the stage marks (round 19) a failed row says
 * its reason in the open, and a timed-out row's reason begins "Checking this model took too long" - a verdict, which
 * the bare /Checking/ read as still in flight, so a settled timeout never counted as settled.
 */
const PENDING_ROW = /Checking…|Checking the orientation/i;

/**
 * Waits until `count` rows carry a VERDICT - not merely text. One definition, because the same
 * mistake was made twice in one day: a pending sentence must never satisfy a check about what the
 * system decided.
 */
function rowsSettled(page, count, ms = 240000) {
  return page.waitForFunction(({ want, pending }) => {
    const lines = [...document.querySelectorAll('[data-ui^="items-detect-"]')].map((node) => (node.textContent ?? '').trim());
    return lines.length === want && lines.every((line) => line.length > 0 && !new RegExp(pending, 'i').test(line));
  }, { want: count, pending: PENDING_ROW.source }, { timeout: ms }).then(() => true, () => false);
}

// ---- the walk ---------------------------------------------------------------------------------

/** Triangle count of an STL file, binary or ASCII. */
function stlTriangles(buffer) {
  if (buffer.length >= 84 && 84 + 50 * buffer.readUInt32LE(80) === buffer.length) return buffer.readUInt32LE(80);
  return (buffer.toString('latin1').match(/facet normal/g) ?? []).length;
}

/** Every vertex x of a binary STL (the whole-plate export), for the arrangement checks. */
function stlVertexXs(buffer) {
  const count = buffer.readUInt32LE(80);
  const xs = [];
  for (let at = 0; at < count; at += 1) for (let k = 0; k < 3; k += 1) xs.push(buffer.readFloatLE(84 + at * 50 + 12 + k * 12));
  return { count, xs };
}

async function exportSupports(d, dir) {
  const download = d.page.waitForEvent('download', { timeout: 600000 });
  await d.page.locator('.export button').nth(1).click();
  const file = path.join(dir, 'supports.stl');
  await (await download).saveAs(file);
  return stlTriangles(readFileSync(file));
}

/** Sections whose tab crashed; the summary names them so a resumed run can never read as a whole one. */
const resumed = [];
/** The browser and Vite the run owns, so a signal or a throw anywhere still stops both. */
let browser;
let vite;

async function walk(url, scratch, dentalFixture) {
  browser = await launch();
  const context = await browser.newContext({ viewport: VIEWPORT, acceptDownloads: true });
  await context.addInitScript(() => { try { localStorage.setItem('mixodental.lang', 'en'); } catch { /* storage off */ } });
  await context.addInitScript(faultLevers);
  const page = await context.newPage();
  shotPage = page;
  /*
   * Slow machines get longer before anything is called stuck: see `forSlowMachines`.
   */
  forSlowMachines(page);
  const errors = [];
  /** Set by the `crash` listener below; a failure reported after it is a symptom of the crash. */
  let crashed = false;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  /*
   * A CRASHED TAB MUST SAY SO, because its symptom is a lie. When the renderer dies, every call
   * after it fails as whatever Playwright happened to be doing: the first run that hit this reported
   * `locator.click: Timeout 30000ms exceeded` on a Drag over button that was perfectly fine, and the
   * next run on the same build reported `Target crashed` from a different call. Two symptoms, one
   * cause, and the first of them sends the reader after the button.
   */
  page.on('crash', () => { crashed = true; errors.push('pageerror: THE BROWSER TAB CRASHED - the failure reported after this is a symptom, not a cause'); });
  const outside = [];
  // Requests AND websockets: "your files never leave this computer" is broken just as well by a socket (cia MD-04).
  page.on('request', (r) => { if (leavesMachine(r.url())) outside.push(r.url()); });
  page.on('websocket', (ws) => { if (leavesMachine(ws.url())) outside.push(ws.url()); });
  const d = makeDriver(page);
  try {
    /*
     * a-k and i: THE PLAIN EDITOR, on the knot fixture - generate, select, delete, zones, per-support
     * settings, export, save and open. It is one section under `--only=a`, because everything in it works
     * on the same plate built by the same first generate, and the dental sections below share nothing
     * with it (checked: not one of its names is read after this block ends).
     */
    if (runs('a')) {
      currentSection = 'a';
      let early;
      await d.generate(url, (seen) => { early = seen; });
      check('i Drag over pressed while the first build runs says so',
        early?.reached === true && early.building && early.status === 'Supports are still building.',
        `status "${early?.status}", build still running at the press ${early?.building}, Drag over engaged while building ${early?.reached}`);

      /*
       * a0. THE EDITOR FITS THE WINDOW. This is checked before anything strokes the canvas, because a canvas
       * taller than the screen breaks every stroke at once and does it SILENTLY: the strokes below aim at
       * fractions of the canvas box, so a canvas running past the bottom of the window sends them into empty
       * space, no pointer event reaches the page, and five checks fail looking like five separate bugs.
       *
       * It happened: `main` had `min-height: 100vh` and no definite height, which left `.workspace`'s
       * `flex-basis: 0%` unresolvable, so it sized to its tallest panel's content instead. At 1440x900 the
       * canvas measured 2063 px inside a 900 px window with the page scrolling.
       */
      const fit = await d.page.evaluate(() => {
        const box = document.querySelector('canvas').getBoundingClientRect();
        return { height: Math.round(box.height), bottom: Math.round(box.bottom), page: document.documentElement.scrollHeight, window: window.innerHeight };
      });
      check('a0 the editor fits the window: the canvas does not run past the bottom of the screen',
        fit.bottom <= fit.window + 1 && fit.page <= fit.window + 1,
        `canvas ${fit.height} px tall, bottom at ${fit.bottom}, page ${fit.page}, window ${fit.window}`);

      // a. Generate and Drag over.
      const first = await d.counts();
      check('a1 generate: automatic count', first.auto === BASE.auto, `auto ${first.auto} (baseline ${BASE.auto}), manual ${first.manual}, removed ${first.removed}`);
      await d.enterDragOver();
      const strokes = [
        ['select, front', [[0.3, 0.5], [0.72, 0.5]], 30],
        ['select, upper part', [[0.32, 0.42], [0.7, 0.42]], 25],
      ];
      const picked = [];
      for (const [, [from, to], moves] of strokes) {
        await d.stroke(from, to, moves);
        picked.push((await d.settle()).selected);
      }
      await d.dragChoice('Unselect').click();
      await d.stroke([0.4, 0.45], [0.6, 0.55], 15);
      picked.push((await d.settle()).selected);
      check('a2 drag over: fixed selection counts', picked.join() === BASE.dragSelected.join(), `selected ${picked.join(', ')} (baseline ${BASE.dragSelected.join(', ')})`);
      await d.quiet();
      await page.keyboard.press('Delete');
      await d.settled();
      const deleted = await d.counts();
      check('a3 Delete removes exactly the selection', deleted.removed === picked.at(-1) && deleted.auto === first.auto - picked.at(-1), `removed ${deleted.removed} of ${picked.at(-1)} selected, auto ${deleted.auto}`);
      await page.keyboard.press('Control+z');
      await d.settled();
      const undone = await d.counts();
      check('a4 Undo brings them back', undone.removed === 0 && undone.auto === first.auto, `removed ${undone.removed}, auto ${undone.auto}`);

      /*
       * a4m: A SELECTED SUPPORT TIP IS DRAGGED TO A NEW SPOT, which is build-order item 7 and the one
       * gesture in this app no unit test can see. geocore `editing/tipDrag.ts` owns every rule and is
       * tested without a browser; what only a real pointer can prove is the PLUMBING - that a press
       * on a tip arms instead of orbiting, that the model under the pointer is what reports the new
       * position, and that the release is read once.
       *
       * THE TRAP THIS CHECK EXISTS FOR, and it has already caught itself: a support stands IN FRONT
       * of the model it grows from, so the pointer move is offered to the support first and
       * `hoverSupport` stops propagation for a contact. Without the mid-drag exception there, the
       * model never hears where the pointer is, the target stays null and every drag cancels - which
       * is exactly what the browser showed before the exception was added.
       *
       * AND IT CANNOT BE PROVED IN THE APP'S OWN PREVIEW PANE. That driver fires no pointer MOVE
       * events r3f can see (`hoverModel` was called zero times across a whole drag), so the gesture
       * looked broken there while arming correctly. Playwright moves the mouse for real, the way
       * `u5d`'s rim-anchor drag relies on. This check is the only instrument that sees this feature.
       *
       * AN AUTOMATIC TIP CANNOT STAY AUTOMATIC: it is re-derived from the placement on every
       * regenerate, so a moved one has nowhere to live. It becomes a deletion at the old spot plus a
       * manual tip at the new one - which is why the assertion is on all three counts at once, and
       * why the TOTAL is the number that must not move.
       *
       * WHAT THIS DOES NOT PROVE, said here rather than left to be assumed:
       *
       *   - that the stored position corresponds to the point the pointer let go on. Held instead by
       *     `tipMove.test.ts` (the target passes through `moveCommands` unchanged) and by `onMoveTip`
       *     converting with the same `inverseTransformPoint` that `onAddContact` uses;
       *   - dragging a tip that is ALREADY manual, so the `manual/move` command itself. Held by
       *     `state/project.test.ts` and `tipMove.test.ts`; what is untested is only the pointer path
       *     to that branch, which is the same press, ray and release as this one.
       *
       * A check that tried both was written and withdrawn after six runs. An already-manual tip
       * cannot be aimed at: its body is about a millimetre wide among four hundred, and its tip sits
       * at the contact, under the model surface, so a press at the drop point hits the model - in the
       * Tips only view too. A flaky check in a release gate is worse than a gap written down.
       *
       * AND A WARNING ABOUT THE WITHDRAWN CHECK'S OWN EVIDENCE, which nearly became a bug report
       * against the app. It reported that no support could be picked after a move - which would be
       * an operator's second nudge failing silently. By hand in the browser it is not true: after a
       * move, supports select normally. The note below carries what has been ruled out and the fact
       * that the walk still disagrees with the browser, unexplained.
       *
       * The lesson is about explanations. An earlier draft of this comment asserted "because the
       * support mesh is still rebuilding" - a cause nobody had checked, which the mesh numbers then
       * disproved. A second one blamed Escape, which was a real flaw in the probe and still did not
       * account for it. Measure before writing a cause down; the comment outlives the guess.
       */
      await d.tool('select').click();
      await d.idle(600);
      // A click on a support selects it; a click on the model selects nothing, so a miss simply
      // leaves the count at zero and the hunt moves on - no clearing between tries.
      const huntBase = await d.counts();
      let press;
      hunt: for (const fy of [0.57, 0.50, 0.63, 0.44, 0.69]) {
        for (const fx of [0.37, 0.45, 0.30, 0.52, 0.60]) {
          await d.stroke([fx, fy], [fx, fy], 1);
          await d.idle(350);
          // `props` not `settle` here: a click's selection is there within a frame, and `settle`
          // costs two seconds a try - a minute of waiting spread across a hunt that mostly misses.
          if ((await d.props()).selected === 1) { press = [fx, fy]; break hunt; }
        }
      }
      if (!press) {
        /*
         * A FAILED HUNT IS A FAILURE, not a skip. This fixture is deterministic - the same knot, the
         * same 429 supports, the same view - so "no click landed on a tip" means something changed
         * that should not have. Counting it as skipped-by-design would let the ONLY guard this
         * gesture has excuse itself while the gate still printed ALL PASS with the tally satisfied.
         */
        check('a4m dragging an automatic tip, not selected first, moves it: deleted where it was, manual where it went, same number of tips',
          false, 'no click in the hunt landed on a single support tip, so there was nothing to drag');
        skippedByDesign += 6;
        note('a4k, a4c, a4w, a4s, a4n and a4o skipped: a4m never found a tip to drag');
      } else {
        /*
         * a4k UNDER 4 PX IS A CLICK (round 42 step 4): the hunt's own press never travelled, so it must have
         * SELECTED and moved nothing. Now that any tip arms a move, this is what keeps a click a click.
         */
        const clicked = await d.counts();
        check('a4k a press on a tip that does not travel is a click: it selects and moves nothing',
          (await d.props()).selected === 1 && clicked.manual === huntBase.manual && clicked.removed === huntBase.removed,
          `selected ${(await d.props()).selected}, counts ${JSON.stringify(huntBase)} -> ${JSON.stringify(clicked)}`);
        // NOT SELECTED FIRST: the first Esc only drops the selection, so the drags below start on a tip nobody chose.
        await page.keyboard.press('Escape');
        await d.idle(400);
        /*
         * a4c OFF THE MODEL CANCELS: a drag from the tip that lets go on empty canvas leaves it where it was and
         * says so (`moveRelease`). It also proves the press ARMED - an orbit would have turned the view and
         * said nothing - so it runs before the real move, on the same tip.
         */
        await d.stroke(press, [0.96, 0.06], 24, { pace: 30 });
        await d.settled();
        const offModel = await d.counts();
        const offSaid = await d.status();
        check('a4c a tip dragged off the model stays where it was, and the app says so',
          offModel.manual === clicked.manual && offModel.removed === clicked.removed && /left where it was/i.test(offSaid),
          `counts ${JSON.stringify(clicked)} -> ${JSON.stringify(offModel)}, the app said "${offSaid}"`);
        /*
         * a4w OUT AND BACK IS A DRAG, NOT A CLICK (Codex review, round 42): the move reads the FURTHEST the pointer
         * went, and the click used to read press-to-release, so a drag that wandered and came home was both - and the
         * click half toggled the tip's selection. Nothing is selected here (Esc above), so a click would show as 1.
         * Whatever the release did to the tip is undone, so a4m below still drags an automatic tip.
         */
        {
          /*
           * ARMED, NOT ORBITED: a4c armed a move at this very spot a moment ago, and the view must be the same picture
           * after (an armed drag that comes home leaves the camera alone; an orbit out and back is not pixel-exact).
           * Without that, "selected 0" would also be the result of a drag that never touched the tip.
           */
          // Both shots with the pointer parked on the same empty spot: a pointer over a tip tints it (hover).
          const shot = async () => { await page.mouse.move(...d.at(0.96, 0.06)); await d.idle(400); return page.locator('canvas').first().screenshot(); };
          const viewBefore = await shot();
          const [sx, sy] = d.at(...press);
          const [ox, oy] = d.at(press[0] + 0.06, press[1] - 0.04);
          await page.mouse.move(sx, sy);
          await d.idle(200);
          await page.mouse.down();
          for (let i = 1; i <= 12; i += 1) { await page.mouse.move(sx + (ox - sx) * i / 12, sy + (oy - sy) * i / 12); await d.idle(30); }
          for (let i = 11; i >= 0; i -= 1) { await page.mouse.move(sx + (ox - sx) * i / 12, sy + (oy - sy) * i / 12); await d.idle(30); }
          await page.mouse.up();
          await d.settled();
          const wandered = (await d.props()).selected;
          const afterWander = await d.counts();
          const sameView = viewBefore.equals(await shot());
          check('a4w a tip drag that goes out and comes back to its start does not select it',
            wandered === 0 && sameView, `selected ${wandered}, same view ${sameView}, counts ${JSON.stringify(offModel)} -> ${JSON.stringify(afterWander)}`);
          if (afterWander.manual !== offModel.manual || afterWander.removed !== offModel.removed) {
            await page.keyboard.press('Control+z');
            await d.settled();
          }
          // TRAP: Escape with NOTHING selected is Done (geocore editing/keys.ts), which leaves the mode and turned a4m
          // into an orbit. Only clear a selection that is there.
          if (wandered > 0) { await page.keyboard.press('Escape'); await d.idle(300); }
        }
        // a4s reads a RECORD of every status line from here on, as x8b does and for its reason: a build can land inside
        // any fixed sample, and a sample then never sees the move's own first line.
        await page.evaluate(() => {
          window.__statusSeen = [];
          const read = () => { const text = document.querySelector('footer strong')?.innerText ?? ''; if (text !== window.__statusSeen.at(-1)) window.__statusSeen.push(text); };
          read();
          new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
        });
        const before = await d.counts();
        let moved;
        // The drop must land ON the model (off it cancels, by design), so a couple of targets are
        // tried before calling it a failure rather than a miss.
        /*
         * 0.6,0.42 IS THE MODEL, PROVED BY THE CHECK BELOW: `e` adds a support by clicking there, and
         * an add only happens on a model hit. Guessing at the silhouette from a screenshot is what
         * failed first - three targets inside the model's bounding box, none of them on its surface,
         * all reported as "nowhere that took it".
         */
        for (const target of [[0.6, 0.42], [0.58, 0.40], [0.62, 0.45], [0.55, 0.38]]) {
          /*
           * PACED, because this is a DRAG and not a sweep. `stroke`'s own note says moves sent as
           * fast as the driver can send them may be coalesced or dropped; a Drag over stroke
           * survives that (it only needs to have swept the line), but a tip move needs the app to
           * SEE a move land on the model - one coalesced burst and the drop has no target at all.
           */
          await d.stroke(press, target, 24, { pace: 30 });
          await d.settled();
          const after = await d.counts();
          if (after.manual === before.manual + 1) { moved = { target, after }; break; }
        }
        const after = moved?.after ?? await d.counts();
        const picked = await d.settle();
        // A tip dragged without being selected stays unselected (`onMoveTip` renames only a selected id).
        check('a4m dragging an automatic tip, not selected first, moves it: deleted where it was, manual where it went, same number of tips',
          moved !== undefined && after.manual === before.manual + 1 && after.removed === before.removed + 1
            && after.auto === before.auto - 1 && after.auto + after.manual === before.auto + before.manual
            && picked.selectedIds.length === 0 && Boolean((await d.props()).units[0]?.lastManualId),
          `before ${JSON.stringify(before)}, after ${JSON.stringify(after)}, dropped at ${moved ? JSON.stringify(moved.target) : 'nowhere that took it'}, selection ${JSON.stringify(picked.selectedIds)}, scene holds ${JSON.stringify((await d.props()).units[0]?.lastManualId ?? null)}`);
        /*
         * a4s: A MOVED SUPPORT IS SAID ONCE ITS BUILD HAS LANDED (cia 2026-12-05, MD-07; `supports/heldEdits.ts`). The
         * move used to say "Support moved." at once, before its build had decided whether it could make the tip at the
         * new spot - and the old one was already gone. Now the move's line comes first, and the build's answer after it.
         */
        {
          const OUTCOME = /^(Support moved\.|No support was built there)/;
          for (let wait = 0; moved && wait < 120; wait += 1) {
            if (await page.evaluate((source) => window.__statusSeen.some((text) => new RegExp(source).test(text)), OUTCOME.source)) break;
            await d.idle(500);
          }
          const seen = await page.evaluate(() => window.__statusSeen);
          const moving = seen.lastIndexOf('Moving the support…');
          const answered = seen.findLastIndex((text) => OUTCOME.test(text));
          check('a4s a moved support says "Moving the support…" at once, then what its build made of it',
            moved !== undefined && moving >= 0 && answered > moving, `status lines since the drag ${JSON.stringify(seen.slice(-6))}`);
        }
        /*
         * AN OPEN QUESTION, KEPT AS A NOTE because it is not understood and a gate may not go red on
         * something nobody can explain. It asks whether a support can still be picked right after a
         * move. In this walk it reports that none can, and NOBODY HAS EXPLAINED WHY.
         *
         * WHAT HAS BEEN RULED OUT, each by measurement rather than argument:
         *   - the support mesh - it is there, hundreds of contacts drawn, every run;
         *   - the camera turning under the drag - screenshots before and after a long drag in the
         *     browser are identical, so the lock holds;
         *   - this probe clearing the selection with Escape, which DID walk it out of Support Edit
         *     Mode (Escape's next rung once nothing is selected is `mode.exit`). It now watches for
         *     a click that CHANGES the selection instead, and still reports nothing pickable;
         *   - the app itself. By hand in the browser: move a tip, then click supports - they select.
         *     Picking also survives a plain remove, and a delete-plus-add reaches the same
         *     `deleted`/`manual` shape a move does and stays pickable.
         *
         * So the app is believed sound and this probe is believed wrong, which is an uncomfortable
         * place to leave it - say so rather than delete the evidence. If it ever flips to "pickable",
         * that is the answer arriving. Do NOT turn this into a check until it is understood.
         */
        const was = (await d.props()).selectedIds.length;
        let again;
        probe: for (const fy of [0.57, 0.50, 0.63, 0.44, 0.69]) {
          for (const fx of [0.37, 0.45, 0.30, 0.52, 0.60, 0.40, 0.34]) {
            await d.stroke([fx, fy], [fx, fy], 1);
            await d.idle(250);
            if ((await d.props()).selectedIds.length !== was) { again = [fx, fy]; break probe; }
          }
        }
        const held = await d.props();
        note(`after a tip was moved, a support ${again ? `was still pickable at ${JSON.stringify(again)}` : 'could NOT be picked anywhere in the 35-point grid'} | support mesh: ${held.tris} triangles, ${held.drawn} contacts drawn`);

        /*
         * THE CAMERA IS THE ONE THING NOTHING HERE WOULD CATCH. If the orbit were ever left on during
         * a drag the view would turn under it, the tip would still arrive where it was dropped, and
         * every assertion above would pass. That fault happened once already - the release effect was
         * keyed on per-move state, so its cleanup handed the orbit back on the first move - and it was
         * caught by review, not by running. Written here so the next reader knows the blind spot.
         */
        /*
         * ONE UNDO, because the move is one batch. Two entries would mean an operator pressing Undo
         * once is left with the tip deleted and not replaced - a hole in the supports, made by the
         * control that was meant to undo the move.
         *
         * AND IT ONLY RUNS IF SOMETHING MOVED. Asserting "the counts are unchanged after Undo" when
         * nothing was ever moved is a check that passes BECAUSE the feature is dead, which is the
         * vacuous pass this project audits for - it duly passed that way on the first run.
         */
        if (moved === undefined) {
          skippedByDesign += 1;
          note('a4n skipped: a4m moved nothing, so there is no move to undo and asserting unchanged counts here would pass vacuously');
        } else {
          // One press per move, and the second one has to put the AUTOMATIC tip back - which is two
          // commands in a single batch. A batch that undid as two entries would leave the operator
          // with the tip deleted and not replaced: a hole, made by the control meant to undo it.
          await page.keyboard.press('Control+z');
          await d.settled();
          const back = await d.counts();
          check('a4n one Undo puts a moved tip back: the move is one batch, not two entries',
            back.auto === before.auto && back.manual === before.manual && back.removed === before.removed,
            `before ${JSON.stringify(before)}, after undo ${JSON.stringify(back)}`);
        }
        /*
         * a4o A DRAG ON EMPTY SPACE STILL TURNS THE VIEW in Select, now that a drag on any support moves it.
         * Read off the canvas pixels, and the instrument is proved first: two shots with no input between them
         * must be identical, or "the picture changed" would pass on render noise alone. Dragged back after.
         */
        const canvasShot = () => page.locator('canvas').first().screenshot();
        const still = [await canvasShot(), await canvasShot()];
        const beforeOrbit = await d.counts();
        await d.stroke([0.04, 0.12], [0.2, 0.12], 20);
        await d.idle(600);
        const turned = await canvasShot();
        const afterOrbit = await d.counts();
        check('a4o in Select, a drag that starts on empty space turns the view and changes no support',
          still[0].equals(still[1]) && !turned.equals(still[1]) && afterOrbit.manual === beforeOrbit.manual && afterOrbit.removed === beforeOrbit.removed,
          `still shots equal ${still[0].equals(still[1])}, view changed ${!turned.equals(still[1])}, counts ${JSON.stringify(beforeOrbit)} -> ${JSON.stringify(afterOrbit)}`);
        await d.stroke([0.2, 0.12], [0.04, 0.12], 20);
        await d.idle(600);
      }
      /*
       * AND THE SELECT STYLE GOES BACK, because this block is the only thing in the file that asks
       * for Click. `strokeUntilSelected` below needs Drag over, and the symptom of leaving it on
       * Click is not a clear failure: it is four "Clear selection failed" notes and later counts
       * quietly including what an earlier line left selected.
       */
      await d.tool('drag').click();
      await d.idle(600);
      await d.exitMode();

      // b. Occlusion had a second half - press Hide models, drag the same line again, and see the supports that
      // were behind the model come into the selection. That control left the app in f716eb4 (PD.11 S1) and nothing
      // else clears `modelsVisible`, so the comparison cannot be made any more; what was left of the check only
      // repeated a2's front drag from a less settled state, and pinning that number would be coverage in name
      // only. Removed with the control. If Hide models ever comes back, so does this check.

      // c. Zone landing, then d. export after zone + Delete.
      const beforeZone = await d.props();
      const countsBefore = await d.counts();
      const painted = await d.paintZoneOnModel();
      note(`zones painted over ${painted > 0 ? 'the model' : 'nothing'} (${painted} strokes landed)`);
      await page.waitForFunction(() => document.querySelector('.edit-badge b') && !/^0 /.test(document.querySelector('.edit-badge b').innerText), null, { timeout: 90000 }).catch(() => {});
      await d.settled();
      const zoned = await d.props();
      const countsZoned = await d.counts();
      // The badge counts the supports the zones hide. "0" means the strokes never landed on the model, which is
      // a different failure from "zones landed and removed nothing".
      const zoneBadge = await page.evaluate(() => document.querySelector('.edit-badge')?.innerText.replace(/\s+/g, ' ') ?? '');
      check('c zone landing: the count and the drawn supports both lose the zoned ones',
        zoned.dropped > 0 && countsZoned.auto < countsBefore.auto && countsZoned.auto === zoned.drawn && zoned.droppedDrawn === 0,
        `auto ${countsBefore.auto} -> ${countsZoned.auto}, drawn supports ${beforeZone.drawn} -> ${zoned.drawn}, dropped by a landing ${zoned.dropped}, dropped still drawn ${zoned.droppedDrawn}; badge "${zoneBadge}"`);
      await d.exitMode();

      await d.enterDragOver();
      await d.stroke([0.3, 0.5], [0.7, 0.5], 30);
      const forDelete = await d.settle();
      await page.keyboard.press('Delete');
      await d.settled();
      const afterDelete = await d.props();
      await d.exitMode();
      const exported = await exportSupports(d, scratch);
      check('d export after zone + Delete matches the build on screen', exported === afterDelete.tris, `exported ${exported} triangles, on screen ${afterDelete.tris} (deleted ${forDelete.selected}, drawn supports ${afterDelete.drawn})`);
      await page.keyboard.press('Control+z');
      await d.settled();
      const restored = await d.counts();
      check('d2 Undo after the export brings the deleted supports back', restored.removed === 0, `removed ${restored.removed}`);

      // e. Remove (the tool), then add at the same spot; Undo and Redo.
      await d.editButton().click();
      await d.idle(600);
      // Round 42: the mode opens on Select whatever it was left on (section a left it on Drag over), so a stray
      // first click selects rather than changes the model.
      const opensOn = await d.tool('select').getAttribute('aria-pressed');
      check('e0 Support Edit Mode opens on Select', opensOn === 'true', `Select pressed: ${opensOn}`);
      await d.tool('add').click();
      await d.idle(2000);
      const base = await d.counts();
      /** Remove is a tool now (round 42), not the right button: one click with it, and back to Add. */
      const removeAt = async (at) => {
        await d.tool('remove').click();
        await d.idle(300);
        await page.mouse.click(...d.at(...at));
        await d.settled();
        await d.tool('add').click();
        await d.idle(300);
      };
      // The spot has to be ON THE MODEL, and the only way to know that is that a click adds a support there.
      // Finding it by removing until a support vanished pointed at the SUPPORT instead, so the re-add
      // afterwards landed on empty space and the app rightly said "Nothing under the cursor".
      let spot;
      search: for (const fy of [0.42, 0.48, 0.36, 0.54, 0.30, 0.60, 0.66]) {
        for (const fx of [0.36, 0.48, 0.60, 0.30, 0.66, 0.24, 0.72]) {
          await page.mouse.move(...d.at(fx, fy));
          await d.idle(200);
          await page.mouse.click(...d.at(fx, fy));
          await d.idle(800);
          await d.quiet();
          if ((await d.counts()).manual !== base.manual + 1) continue;
          // On the model. Now it also has to carry an automatic support within click reach, or the removal
          // below is a no-op and there is nothing for Undo and Redo to walk.
          await page.keyboard.press('Control+z');
          await d.settled();
          await removeAt([fx, fy]);
          if ((await d.counts()).removed === base.removed + 1) {
            await page.keyboard.press('Control+z');
            await d.settled();
            spot = [fx, fy];
            break search;
          }
        }
      }
      if (!spot) check('e Remove tool at a spot', false, 'no spot on the model took a support');
      else {
        const step = async () => { await d.settled(); return d.counts(); };
        // A RIGHT-CLICK REMOVES NOTHING (round 42): it used to remove in every tool, a second, buttonless way to
        // destroy work. On a spot proved to carry a support within click reach, so a live rule would show here.
        await page.mouse.click(...d.at(...spot), { button: 'right' });
        const rightClicked = await step();
        check('e1 a right-click removes nothing and adds nothing', rightClicked.removed === base.removed && rightClicked.manual === base.manual,
          `removed ${base.removed} -> ${rightClicked.removed}, manual ${base.manual} -> ${rightClicked.manual}`);
        // The spot is on the model, so Remove there takes the AUTOMATIC support within click reach - which is
        // what this check has always been about: a removal and a manual add at the same place, both surviving
        // undo and redo.
        await removeAt(spot);
        const removed = await step();
        await page.mouse.click(...d.at(...spot));
        const added = await step();
        // What the app said about that click: "Support added..." or a miss. Without it a failure here cannot be
        // told apart from the click landing on empty space where the removed support used to be drawn.
        const addSaid = await d.status();
        const keeps = added.manual === 1 && added.removed === removed.removed;
        await page.keyboard.press('Control+z');
        const undoAdd = await step();
        await page.keyboard.press('Control+z');
        const undoRemove = await step();
        await page.keyboard.press('Control+Shift+z');
        const redoRemove = await step();
        await page.keyboard.press('Control+Shift+z');
        const redoAdd = await step();
        check('e remove then add at the same spot keeps the manual support', keeps, `at ${spot}: removed ${removed.removed}, then manual ${added.manual} removed ${added.removed}; the app said "${addSaid}"`);
        check('e Undo and Redo walk both steps',
          undoAdd.manual === 0 && undoAdd.removed === removed.removed && undoRemove.removed === base.removed && redoRemove.removed === removed.removed && redoRemove.manual === 0 && redoAdd.manual === 1 && redoAdd.removed === removed.removed,
          `undo add ${undoAdd.manual}/${undoAdd.removed}, undo remove ${undoRemove.manual}/${undoRemove.removed}, redo remove ${redoRemove.manual}/${redoRemove.removed}, redo add ${redoAdd.manual}/${redoAdd.removed} (manual/removed)`);
      }
      await d.exitMode();

      // f. Per-support settings.
      // From below, where the supports are. c has just taken a zone out of the middle of the model, which is
      // where the front view's strokes used to land, and supports attach underneath anyway: a5 picks up 67 tips
      // from this view and none from the front. g and k stroke after this and inherit it.
      await d.button('Bottom view').click();
      await d.idle(1500);
      await d.measureCanvas();
      const shape = page.locator('.panel.right section').filter({ has: page.locator('h3', { hasText: /Support shape/ }) });
      const pointField = () => shape.locator('[data-ui="setting-pointDiameter"] input');
      const setPoint = async (value) => { await pointField().fill(value); await pointField().press('Enter'); await d.idle(2500); };
      await d.enterDragOver();
      await d.strokeUntilSelected();
      const chosen = await d.settle();
      const defaults = await d.props();
      await setPoint('0.6');
      const custom = await d.props();
      check('f1 Point Ø on the selection customises exactly those', custom.customised === chosen.selected && custom.point === defaults.point, `selected ${chosen.selected}, customised ${custom.customised}, object Point Ø ${custom.point}`);
      await d.button('Clear selection').click({ timeout: 3000 }).catch(() => {});
      await d.exitMode();
      await setPoint('0.35');
      const changed = await d.props();
      check('f2 changing the default leaves them customised', changed.customised === chosen.selected && changed.point === 0.35, `customised ${changed.customised}, default Point Ø ${changed.point}`);
      await page.locator('.shape-band button').click();
      await d.idle(1200);
      await d.settle();
      await shape.locator('.shape-head button').click();
      await d.idle(1500);
      const reset = await d.props();
      check('f3 Reset clears them', reset.customised === 0, `customised ${reset.customised}`);
      await page.keyboard.press('Control+z');
      await d.idle(1500);
      const unreset = await d.props();
      check('f4 Undo brings them back', unreset.customised === chosen.selected, `customised ${unreset.customised}`);
      await d.exitMode();

      /*
       * g AND g-pre ARE RETIRED (2026-11-14). The rule is still tested; it is tested somewhere it
       * can be tested deterministically.
       *
       * THE RULE: a queued brush step keeps the mode it was made with, so pressing Unselect while a
       * Select stroke is still draining must not unselect that stroke's remainder.
       *
       * WHERE IT IS TESTED NOW: mixo-geocore `editing/strokeQueue.test.ts`, which owns
       * `createStrokeQueue` -- the queue this very rule lives in. The case is named
       * "a step keeps the brush mode and radius it was made with (switching to Unselect mid-queue
       * does not unselect the old stroke's remainder)", with a companion for the opposite
       * direction. Eight cases, no browser, 3 ms. The layer is renderer-free by design, which is
       * exactly the "pure before stateful" the code principle asks for.
       *
       * WHY IT LEFT THIS WALK, measured rather than argued. `g` tried to produce a mid-queue state
       * by slowing the CPU and racing the tool switch against it. That race cannot be made
       * reliable, and the evidence is three identical isolated runs at one rate on one idle
       * machine:
       *
       *   pending 55, unthrottled 55    the stroke had already finished; nothing was mid-queue
       *   pending 251, unthrottled 53   251 selected where this line reaches about 56
       *   pending 0, unthrottled 0      the stroke selected nothing at all
       *
       * At 2x no queue formed at all. So in every run the check either proved nothing or measured
       * something other than the rule, and the two runs whose precondition once passed are now
       * known to have been vacuous. The instrumented run settled the last doubt: the page received
       * 33 pointer moves on a dead-straight line (bbox [530,546,896,546]), so input delivery was
       * never the problem -- there is simply no reliable mid-queue moment to catch from out here.
       *
       * The pointer-geometry recorder and the id-set reporting added while diagnosing this are
       * kept: `d.props()` returns `selectedIds`, which is what told a count apart from WHICH
       * supports, and the next check that needs it will not have to build it again.
       *
       * DO NOT RE-ADD A THROTTLED VERSION. If this rule ever needs a browser-level check, give the
       * app a deterministic way to enqueue steps and switch the tool in one tick, and assert on
       * that. A CPU-throttle race is the wrong instrument and has now cost four wrong diagnoses.
       */

      // k. Select them from another object: the active object has none, the first selected object with customised supports takes over.
      await page.setInputFiles('.drop input[type=file]', FIXTURE);
      await page.waitForFunction(() => document.querySelector('footer')?.innerText.includes('2 objects'), null, { timeout: 60000 });
      await d.settled();
      await d.button('Select all').click();
      await d.idle(500);
      const beforeSelectThem = await d.props();
      await page.locator('.shape-band button').click();
      await d.idle(1500);
      const afterSelectThem = await d.props();
      const selectStatus = await d.status();
      check('k Select them with the active object bare switches to the first object with customised supports',
        beforeSelectThem.active !== beforeSelectThem.first && afterSelectThem.active === afterSelectThem.first && afterSelectThem.selected === chosen.selected && new RegExp(`^${chosen.selected} customised supports selected on .+\.$`).test(selectStatus),
        `active was ${beforeSelectThem.active === beforeSelectThem.first ? 'first' : 'second'}, now ${afterSelectThem.active === afterSelectThem.first ? 'first' : 'second'}, selected ${afterSelectThem.selected} of ${chosen.selected}, status "${selectStatus}"`);
      await d.exitMode();
      for (let step = 0; step < 8 && !(await d.footer()).includes('1 object'); step += 1) {
        await page.keyboard.press('Control+z');
        await d.idle(700);
      }
      check('k2 Undo takes the second object away again', (await d.footer()).includes('1 object') && (await d.props()).customised === chosen.selected, `footer ${(await d.footer()).includes('1 object') ? '1 object' : 'more objects'}, customised ${(await d.props()).customised}`);

      // a5. Drag over from Bottom view (the camera stays there, so it runs last).
      await d.enterDragOver();
      await d.button('Clear selection').click({ timeout: 3000 }).catch(() => {});
      await d.button('Bottom view').click();
      await d.idle(1500);
      const fromBelow = await d.strokeUntilSelected(1);
      check('a5 drag over from Bottom view picks up the tips it can see', fromBelow.selected > 0, `selected ${fromBelow.selected}`);
      await d.exitMode();

      // i. Save project, reload, Open it: the same work comes back; Open over objects is one Undo.
      // The delete here only adds to the removals; e has already made some, which is what i1 asserts. If no
      // stroke finds anything this late - the zone and the earlier deletes have taken a lot out - say so and
      // carry on rather than losing the save and open checks over it.
      await d.enterDragOver();
      try {
        await d.strokeUntilSelected();
        await d.settle();
        const customisedBefore = (await d.props()).customised;
        await page.keyboard.press('Delete');
        await d.settled();
        /*
         * THIS STROKE CAN PICK EXACTLY WHAT f1 CUSTOMISED: both stroke the first line that works from Bottom view. On
         * 2026-12-03 one run deleted all 56 customised supports here and failed i1; the next run deleted 45 others and
         * passed - which set the line catches is chance. Deleting them leaves i1 nothing customised to save, so a
         * delete that took them all is undone; the removals i1 needs are already there from e.
         */
        if (customisedBefore > 0 && (await d.props()).customised === 0) {
          await page.keyboard.press('Control+z');
          await d.settled();
          note(`i: the delete before the save took every customised support (${customisedBefore}); undone`);
        }
      } catch {
        note('no stroke found supports to delete before the save; the earlier removals carry i1');
      }
      await d.exitMode();
      const projectStats = async () => ({ ...(await d.counts()), customised: (await d.props()).customised, zones: (await d.props()).zones });
      // The undos above can walk back into the zone painting from c, and i1 is about the saved file holding
      // every kind of hand edit. Paint one again if the undos took them all.
      if ((await d.props()).zones === 0) {
        const again = await d.paintZoneOnModel();
        await d.exitMode();
        note(`zones repainted before the save (${again} strokes landed, ${(await d.props()).zones} on the unit)`);
      }
      const leavePrompt = () => page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
      const before = await projectStats();
      check('i1 the work to save has every kind of hand edit', before.manual > 0 && before.removed > 0 && before.customised > 0 && before.zones > 0, JSON.stringify(before));
      const unsaved = await leavePrompt();
      const download = page.waitForEvent('download', { timeout: 120000 });
      await d.button('Save project').click();
      const projectFile = path.join(scratch, 'knot.mixodental');
      const saved = await download;
      await saved.saveAs(projectFile);
      await d.settled();
      const bytes = readFileSync(projectFile);
      const raw = gunzipSync(bytes);
      note(`project file ${saved.suggestedFilename()}: ${bytes.length} bytes gzip, ${raw.length} bytes plain`);
      /*
       * THE VERSION COMES FROM THE SOURCE, not from a number typed here. It was `=== 1` and went red
       * the day meshes moved to base64 and the format bumped to 2 - a check failing on a change it
       * was never about. What this check is FOR is that a saved file carries the header at all.
       */
      const header = JSON.parse(raw.toString('utf8').slice(0, 200).replace(/,"scene".*$/s, '}'));
      /*
       * THIS BROWSER SAVES BY DOWNLOAD (no save dialog here, as in Firefox and Safari), and a page cannot see a
       * download land - so since cia MD-01 (2026-11-21) that save does NOT clear the leave prompt and does not say
       * "Saved": it says where the file went. This check used to assert the opposite, which is the unsafe
       * behaviour the audit found. A save through the dialog still clears it (`saveOutcome`, its unit test).
       */
      check('i2 Save writes knot.mixodental with the format header; a download save keeps the leave prompt and says where the file went',
        saved.suggestedFilename() === 'knot.mixodental' && header.app === 'mixodental' && header.version === PROJECT_VERSION && unsaved === true && (await leavePrompt()) === true && /^Sent knot[.]mixodental to your browser's downloads/.test(await d.status()),
        `file ${saved.suggestedFilename()}, header ${JSON.stringify(header)}, prompt before the save ${unsaved}, status "${await d.status()}"`);

      await page.goto(url);

      await enterEditor(page);
      await d.idle(1500);
      await page.evaluate(() => {
        window.__longTasks = [];
        new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__longTasks.push(Math.round(entry.duration)); }).observe({ type: 'longtask', buffered: false });
      });
      const chooser = page.waitForEvent('filechooser');
      await d.button('Open project').click();
      await (await chooser).setFiles(projectFile);
      await page.waitForFunction(() => /[1-9][\d,]* automatic/.test(document.querySelector('footer')?.innerText ?? ''), null, { timeout: 120000 });
      await d.settled();
      note(`Open project main-thread long tasks (ms): ${JSON.stringify(await page.evaluate(() => window.__longTasks))}`);
      const after = await projectStats();
      check('i3 Open after a reload: automatic, manual, removed, customised and zones are identical', JSON.stringify(after) === JSON.stringify(before), `before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
      check('i4 a freshly opened project has nothing unsaved', (await leavePrompt()) === false && (await d.status()) === 'Opened knot.mixodental.', `status "${await d.status()}"`);

      await page.goto(url);

      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', FIXTURE);
      await page.waitForFunction(() => document.body.innerText.includes('knot'), null, { timeout: 60000 });
      await d.settled();
      const chooser2 = page.waitForEvent('filechooser');
      await d.button('Open project').click();
      await (await chooser2).setFiles(projectFile);
      await page.waitForFunction(() => document.querySelector('.undo-toast'), null, { timeout: 120000 });
      // The toast counts down 6 s; hold it with the pointer while the plate settles. A slow machine outlasts
      // it, and then there is nothing left to hover: that is not a failure, it is the toast doing its job, and
      // the Undo below already falls back to the keyboard. Tolerated here exactly as it is tolerated there.
      await page.locator('.undo-toast').hover({ timeout: 5000 }).catch(() => {});
      await d.settled();
      const over = await projectStats();
      await page.locator('.undo-toast').hover().catch(() => {});
      const byToast = await page.locator('.undo-toast button').click({ timeout: 5000 }).then(() => true).catch(() => false);
      if (!byToast) {
        note('the Undo toast counted out while the plate settled; undoing with the keyboard instead');
        await page.keyboard.press('Control+z');
      }
      await d.settled();
      const undoneOpen = await projectStats();
      check('i5 Open over an object offers Undo, and Undo restores the plate as it was',
        over.auto === before.auto && undoneOpen.auto === 0 && undoneOpen.manual === 0 && undoneOpen.zones === 0 && (await page.locator('footer').innerText()).includes('1 object'),
        `opened ${JSON.stringify(over)}, after Undo ${JSON.stringify(undoneOpen)}`);

      const wrong = path.join(scratch, 'wrong.mixodental');
      writeFileSync(wrong, JSON.stringify({ app: 'mixodental', version: 99, scene: { units: [], selectedUnitIds: [] } }));
      const chooser3 = page.waitForEvent('filechooser');
      await d.button('Open project').click();
      await (await chooser3).setFiles(wrong);
      await d.idle(1000);
      check('i6 a newer file is refused with a message and the plate stays', /newer version/.test(await d.status()) && (await page.locator('footer').innerText()).includes('1 object'), `status "${await d.status()}"`);

      /*
       * a12 / a13: LAY FLAT ("Any model", owner 2026-11-30: "detect largest face as bottom"; rounds 21-23). A slab
       * standing on its thin edge must be laid on a big 40 x 20 mm face - the status names the area, 800 mm2 - and the
       * curved knot, which has no flat face to stand on, must be refused in words and left exactly as it was. Both
       * reviewers named the risk this guards: the turn is the engine's guess, so it must be said, and a wrong or
       * missing base must never turn the model silently.
       */
      await page.setInputFiles('.drop input[type=file]', SLAB_ON_EDGE);
      // Waits for the IMPORT, not `d.settled()`: the knot's build is left failed by i6's refused file, and a failed
      // build never settles - which hung this check for five minutes the first time it ran.
      await page.waitForFunction(() => /2 objects/.test(document.querySelector('footer')?.innerText ?? ''), null, { timeout: 60000 }).catch(() => {});
      /*
       * a12p: THE FACE IS SHOWN BEFORE THE TURN (round 33, A). Pointing at the key tints the face it will put down;
       * leaving it takes the tint off. Read from the viewport's own prop, since the preview pane sees no pointer moves.
       */
      const slabBefore = (await d.props()).activeRotation;
      await page.locator('[data-ui="transform-lay-flat"]').hover();
      const tintDeadline = Date.now() + 60000;
      let tinted = 0;
      while (Date.now() < tintDeadline && (tinted = (await d.props()).tinted) === 0) await page.waitForTimeout(250);
      const stillStanding = JSON.stringify((await d.props()).activeRotation) === JSON.stringify(slabBefore);
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      const cleared = (await d.props()).tinted;
      check('a12p pointing at Lay flat tints the face it will put down, before any turn, and leaving clears it',
        tinted > 0 && stillStanding && cleared === 0, `tinted ${tinted} faces, unturned ${stillStanding}, after leaving ${cleared}`);
      await page.locator('[data-ui="transform-lay-flat"]').click();
      await page.waitForFunction(() => /Laid slab-on-edge|No flat face of slab-on-edge|Lay flat could not run/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
      const laid = await d.status();
      const slabTurn = (await d.props()).activeRotation ?? [0, 0, 0];
      check('a12 Lay flat stands a slab on its largest flat face and says which (800 mm²)',
        /Laid slab-on-edge on its largest flat face \(800 mm²\)/.test(laid) && slabTurn.some((angle) => Math.abs(angle) > 0.1),
        `status "${laid}", rotation ${JSON.stringify(slabTurn)}`);
      await page.locator('.units li button', { hasText: 'knot' }).first().click();
      const knotBefore = (await d.props()).activeRotation;
      await page.locator('[data-ui="transform-lay-flat"]').click();
      await page.waitForFunction(() => /Laid knot|No flat face of knot|Lay flat could not run on knot/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
      const refused = await d.status();
      const knotAfter = (await d.props()).activeRotation;
      check('a13 Lay flat refuses a model with no flat base in words, and leaves it as it was',
        /No flat face of knot can stand on the plate/.test(refused) && JSON.stringify(knotBefore) === JSON.stringify(knotAfter),
        `status "${refused}", rotation ${JSON.stringify(knotBefore)} -> ${JSON.stringify(knotAfter)}`);

    }

    // m. A drop of several files where one is bad: its own section, so it can be re-run in a minute.
    if (runs('m')) {
      currentSection = 'm';
      /*
       * ONE BAD FILE IN A DROP IS ITS OWN FAILURE, NOT THE DROP'S. The read loop used to sit in a
       * single try, so any refusal aborted the whole drop and added NOTHING - throwing away the files
       * that were fine because one was not. With a single file that is the same behaviour; with a case
       * of several it is the thing a per-file row cannot be built on.
       *
       * NO `quiet()` HERE. It waits for the activity list to hide, and after a deliberate failure that
       * list is SUPPOSED to keep the failure visible - waiting for it to go away timed this check out
       * at 300 s the first time, which was the check being wrong and not the app.
       */
      await page.goto(url);
      await enterEditor(page);
      const halfGood = path.join(scratch, 'half-good.stl');
      writeFileSync(halfGood, 'solid x\nthis is not a mesh\n');
      await page.setInputFiles('.drop input[type=file]', [FIXTURE, halfGood, FIXTURE]);
      await page.waitForFunction(() => /2 objects/.test(document.querySelector('footer')?.innerText ?? ''), null, { timeout: 180000 }).catch(() => {});
      await d.idle(2000);
      const mixedDrop = await d.props();
      check('m1 one damaged file in a drop of three refuses only itself: the other two import',
        mixedDrop.units.length === 2 && /half-good/.test(await d.status()),
        `units ${mixedDrop.units.length}, status "${await d.status()}"`);

      /*
       * THE ITEMS PAGE. A drop of several models on the Drop page must yield one ROW PER FILE, which is
       * the thing two separate bugs used to prevent: `StartScreen` took `files.find(isStl)` and threw
       * the rest away, and `importFiles` sliced a drop to one file whenever Step 1 was waiting. Either
       * one alone made a five-file drop indistinguishable from a one-file drop.
       */
      await page.goto(url);
      // The Drop page has to be mounted before a synthetic drop has anything to dispatch on: the
      // first version of this went straight from `goto` to `evaluate` and read `null.dispatchEvent`.
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      const dropModels = (names) => page.evaluate(({ files }) => {
        const transfer = new DataTransfer();
        for (const file of files) transfer.items.add(new File([file.text], file.name));
        document.querySelector('.start-screen').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      }, { files: names });
      const cube = cubeStl();
      await dropModels([{ name: 'one.stl', text: cube }, { name: 'two.stl', text: cube }, { name: 'three.stl', text: cube }]);
      /*
       * THE FILES ARRIVE ON THE DROP, AND THE QUESTION COMES AFTER THEM.
       *
       * This check used to assert the opposite, and its own comment is why the fork survived four
       * Fable passes and an EGM round: *"One file still goes straight in on the default aligner type
       * - that is the fast path, and the ordinary single-aligner case."* Stated as a feature, in the
       * walk, in the map and in the code comments. A reviewer audits against the rationale you hand
       * them, so nobody asked how many destinations the entry had.
       *
       * It had two, and they were not equivalent: several files waited for the purpose, while one
       * file skipped the question entirely on a GUESSED profile - so a dropped denture entered the
       * aligner flow and was told to draw a rim. The owner's ruling of 2026-11-18 collapsed it: a
       * drop is a case and the deck takes it, at every count. `m11` holds the single-file half of
       * this rule and `src/components/startDrop.test.ts` holds the whole matrix.
       */
      const askedAfter = await page.waitForSelector('[data-ui="items-unanswered"]', { timeout: 120000 }).then(() => true, () => false);
      check('m1b a drop imports at once and the deck names the files, rather than asking before them',
        askedAfter && (await page.locator('.items-page').count()) === 1,
        `unnamed line ${askedAfter}, items page ${await page.locator('.items-page').count()}`);
      // The rows exist from the DROP: no press is needed to see what arrived.
      const rows = await page.waitForFunction(() => document.querySelectorAll('.items-row').length === 3, null, { timeout: 180000 })
        .then(() => true, () => false);
      check('m2 a drop of three models on the Drop page gives three rows, not one',
        rows, `rows ${await page.locator('.items-row').count()}`);
      // From here on the section needs a detected case, so answer the deck's question once.
      await answerCase(page);
      check('m3 every row is named for its unit, so removing one cannot re-point the others',
        (await page.locator('.items-row[data-ui^="items-row-unit-"]').count()) === 3
        && (await page.locator('[data-ui^="items-preview-unit-"]').count()) === 3,
        `named rows ${await page.locator('.items-row[data-ui^="items-row-unit-"]').count()}`);
      /*
       * EVERY row, and the triangle count too. This read `.first()` only - so two rows could have
       * shown nothing and it would have passed - and it never checked the triangle count although
       * its own name claimed to. The three cubes are identical, so every row must read the same.
       */
      /*
       * WHAT A CARD SAYS ABOUT ITS FILE CHANGED ON 2026-11-18, at the owner's asking: *"instead of
       * triangles, show dimensions and file size"*. The triangle count is a MACHINE fact - it is
       * what the case costs to hold and generate, which the deck's budget line now says once for
       * the whole case - so it moved to the cell's `title`, where a curious reader finds it and it
       * does not take the line every card spends telling a lab something about its model.
       *
       * The title is asserted too. Moving a fact out of sight is exactly how a fact quietly stops
       * being shown at all, and `allInnerTexts` cannot see an attribute.
       */
      const previews = await page.locator('.items-row .preview').allInnerTexts();
      const previewTitles = await page.locator('.items-row .preview').evaluateAll(
        (nodes) => nodes.map((node) => node.getAttribute('title') ?? ''));
      check('m4 every card carries its own size and file size, keeps the triangle count under the pointer, and the page says how many are left',
        previews.length === 3
        && previews.every((text) => /\d+ × \d+ × \d+ mm/.test(text) && /\d+ (KB|MB|GB)/.test(text))
        && previewTitles.every((title) => /\d+ triangles/.test(title))
        && new Set(previews).size === 1
        && /3 files left/.test(await page.locator('.items-left').innerText()),
        `${JSON.stringify(previews)} / ${JSON.stringify(previewTitles)} / ${await page.locator('.items-left').innerText()}`);
      /*
       * THE BATCH RUNS, ROW BY ROW. One `dentalOrient` per row once the purpose is pressed - it takes
       * the profile as an argument, which is why the purpose had to come first. Cubes have no rim, so
       * every row here settles on "No rim found", and what this proves is that each row got its OWN
       * answer rather than one imposed on the list.
       */
      const detected = await rowsSettled(page, 3);
      const lines = await page.locator('[data-ui^="items-detect-"]').allInnerTexts();
      check('m4b the batch gives every row its own orientation result',
        detected && lines.length === 3 && lines.every((text) => /No rim found/.test(text)),
        `detect lines ${JSON.stringify(lines)}; rows ${await page.locator('.items-row').count()}, unit rows ${await page.locator('.items-row:not(.items-row--refused)').count()}, detect spans ${await page.locator('[data-ui^="items-detect-"]').count()}, names ${JSON.stringify(await page.locator('.items-row .name').allInnerTexts())}`);

      /*
       * EVERY ROW GETS A PICTURE, AND THE MODEL IS IN IT. The pictures are drawn one row per task, so
       * the wait is for all three rather than for the first.
       *
       * "A picture exists" would be a weak check: an empty frame renders a perfectly valid PNG of the
       * paper background. So this reads the pixels back - the CENTRE of each picture against its
       * CORNER. The corner is background; the centre is the cube. If they match, nothing was drawn,
       * whatever the data URL says.
       */
      const drawn = await page.waitForFunction(
        () => [...document.querySelectorAll('[data-ui^="items-shot-unit-"] img')].filter((node) => (node.getAttribute('src') ?? '').startsWith('data:image/png')).length === 3,
        null, { timeout: 240000 }).then(() => true, () => false);
      const shots = drawn ? await page.evaluate(async () => {
        const read = (source) => new Promise((resolve) => {
          const image = new Image();
          image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = image.naturalWidth;
            // `willReadFrequently`, because this reads pixels straight back and Chrome warns about
            // exactly that - a warning check `h` would report as if the APP had logged it.
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(image, 0, 0);
            const at = (x, y) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3).join(',');
            resolve({ size: image.naturalWidth, corner: at(2, 2), centre: at(Math.floor(image.naturalWidth / 2), Math.floor(image.naturalWidth / 2)) });
          };
          image.onerror = () => resolve({ size: 0, corner: '', centre: '' });
          image.src = source;
        });
        return Promise.all([...document.querySelectorAll('[data-ui^="items-shot-unit-"] img')].map((node) => read(node.getAttribute('src'))));
      }) : [];
      check('m4c every row carries its own drawn picture, with the model actually in it',
        drawn && shots.length === 3 && shots.every((shot) => shot.size > 0 && shot.centre !== shot.corner),
        `shots ${JSON.stringify(shots)}`);

      /*
       * THE DECK, MEASURED. THIS IS THE CHECK THE LAST TWO DAYS NEEDED AND DID NOT HAVE.
       *
       * It replaces `m4d` and `m4e`, which watched the tool rail that left this page on 2026-11-18.
       * It is not a like-for-like replacement and it is not meant to be: the owner found FIVE defects
       * on this screen by looking at it, after a green suite, a clean type check and a 190-check walk
       * had all passed - a 109px row, a stretched render, unpadded dropdowns, a footer floating in
       * the middle of the window, and keys flush against the glass.
       *
       * Every one of them lives in COMPUTED GEOMETRY, and every check this walk had asked about
       * BEHAVIOUR: is the control present, does the press do something, does the text say the right
       * words. A `data-ui` hook cannot be stretched, and `toContain('data-ui=...')` passes just as
       * happily on a tile squashed by a fifth. So this one reads back NUMBERS, and it asserts the
       * ones nobody suspected as well as the ones they did - which is the whole lesson:
       *
       *   - `rowHeight`   a worklist row is a LINE. 109px x 30 models is 2,600px of scrolling.
       *   - `shotAspect`  the tile is square because `drawThumbnail` renders a square. A 36x44 frame
       *                   stretched a real 3D render by a fifth, which is what stopped it looking
       *                   like one. `imgStretch` checks the picture itself wherever one was drawn
       *                   (a runner with no WebGL draws none, hence the null).
       *   - `padless`     a native select with no side padding sets its text against the frame. The
       *                   invisible overlay selects (the `.lang-select` pattern) are excluded by
       *                   opacity: those are deliberately bare.
       *   - `footGap`     the page fills the window, so its footer sits ON the app's status bar
       *                   rather than wherever the list happened to stop.
       *   - `sideways`    nothing escapes the viewport, and the gutter keeps keys off the glass.
       *
       * Tolerances are generous on purpose. This is not a pixel-perfect snapshot - those fail on
       * every font update and get disabled - it is a set of floors and ceilings that only a real
       * regression crosses.
       */
      const geom = await page.evaluate(() => {
        const box = (node) => node?.getBoundingClientRect();
        const row = box(document.querySelector('.items-row'));
        const shot = box(document.querySelector('.items-row .shot'));
        const img = document.querySelector('.items-row .shot img');
        const deckFoot = box(document.querySelector('.items-footer'));
        const chrome = box([...document.querySelectorAll('footer')].pop());
        const imgBox = img ? box(img) : undefined;
        const padless = [...document.querySelectorAll('.items-page select')].filter((node) => {
          const style = getComputedStyle(node);
          return style.opacity !== '0' && parseFloat(style.paddingLeft) < 6;
        }).length;
        return {
          rowHeight: row ? Math.round(row.height) : -1,
          shotAspect: shot ? Number((shot.width / shot.height).toFixed(3)) : -1,
          imgStretch: imgBox && img.naturalWidth
            ? Number(Math.abs((imgBox.width / imgBox.height) / (img.naturalWidth / img.naturalHeight) - 1).toFixed(3))
            : null,
          padless,
          footGap: deckFoot && chrome ? Math.round(chrome.top - deckFoot.bottom) : -1,
          sideways: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
        };
      });
      /*
       * THE CEILING MOVED WHEN THE DECK BECAME CARDS (2026-11-18), and the rule behind it did not.
       * A ROW was held to one line because a row spends the window's whole width on one model and
       * stacks the next below it, so height was pure scroll. A CARD spends ~230px and TILES, so its
       * height buys a picture three times the area while more models fit on a screen at once -
       * which is the owner's own reason for the change. What still has to hold is that a card is
       * NOT UNBOUNDED.
       *
       * 420px is that bound, and it is measured rather than guessed: a card at 208px wide is a
       * 192px square picture, its name, its size line, its category and type, and its keys - 358px,
       * or 365px on a failed card where Open, Retry and Remove wrap to two rows. The ceiling leaves
       * room for a second wrapped row and nothing more. An earlier 360 here was a number invented
       * before the card was built, and it failed the gate on a card that was behaving exactly as
       * designed - which is a check about the author's guess rather than about the screen.
       */
      check('m4d the deck measures up: cards that stay compact, a square undistorted tile, padded dropdowns, the footer on the floor, nothing off the edge',
        geom.rowHeight > 0 && geom.rowHeight <= 420
        && Math.abs(geom.shotAspect - 1) < 0.05
        && (geom.imgStretch === null || geom.imgStretch < 0.02)
        && geom.padless === 0
        && geom.footGap >= -2 && geom.footGap <= 8
        && geom.sideways === 0,
        JSON.stringify(geom));

      /*
       * THE LIVE PICTURE IS ON SCREEN, on the card and in the enlarge view - owner, 2026-11-28: "the preview
       * thumbnail fail to drag and rotate. enlarge also fail to show 3d model". Both were one CSS defect: the
       * still is `visibility: hidden` while live and KEEPS ITS BOX, so the canvas in normal flow sat one picture
       * lower, clipped by `.shot`'s overflow. The renderer drew, the drag turned it, and nobody could see either.
       * No check had ever looked at a live card, which is how ten days went by.
       *
       * So this reads what is visible: the canvas's box lies on the picture's box, the canvas holds the model
       * (centre unlike corner, as m4c reads the still), and a turn changes the pixels. Keyboard focus is the
       * way in because it goes live at once and a scripted pointer dwell is not what is under test.
       */
      const liveRead = (scope) => page.evaluate((root) => {
        const host = root ? document.querySelector(root) : document;
        const shot = host?.querySelector('.shot--live');
        const canvas = shot?.querySelector('canvas');
        if (!shot || !canvas || !canvas.width) return null;
        const a = shot.getBoundingClientRect();
        const b = canvas.getBoundingClientRect();
        // Read a COPY: the app's canvas already has its own context, so asking it for `willReadFrequently`
        // is ignored and Chrome warns on the readbacks - a warning check `h` reports as the app's.
        const n = canvas.width;
        const copy = document.createElement('canvas');
        copy.width = copy.height = n;
        const context = copy.getContext('2d', { willReadFrequently: true });
        context.drawImage(canvas, 0, 0);
        const at = (x, y) => [...context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3).join(',');
        // A coarse signature over a grid, so a turn that moves the model shows as a changed string.
        let sig = '';
        for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) sig += at(n * i / 8, n * j / 8) + ';';
        return {
          offTop: Math.round(b.top - a.top), offLeft: Math.round(b.left - a.left),
          sizeMatch: Math.abs(b.width - a.width) < 3 && Math.abs(b.height - a.height) < 3,
          drawn: at(n / 2, n / 2) !== at(2, 2), sig,
        };
      }, scope);
      const firstShot = page.locator('.items-row .shot').first();
      await firstShot.focus();
      await page.waitForFunction(() => document.querySelector('.items-row .shot--live canvas')?.width > 0, null, { timeout: 20000 }).catch(() => {});
      await d.idle(300);
      const cardBefore = await liveRead('.items-row');
      await page.keyboard.press('ArrowRight');
      await d.idle(300);
      const cardAfter = await liveRead('.items-row');
      await firstShot.blur();
      await page.locator('[data-ui^="items-enlarge-"]').first().click();
      await page.waitForFunction(() => document.querySelector('[data-ui="card-enlarge"] .shot--live canvas')?.width > 0, null, { timeout: 20000 }).catch(() => {});
      await d.idle(300);
      const enlarged = await liveRead('[data-ui="card-enlarge"]');
      await page.locator('[data-ui="card-enlarge-close"]').click();
      await d.idle(200);
      // Within 2px: `.shot` has a 1px border and the canvas fills its padding box. The defect was a whole picture off.
      const onPicture = (read) => read && Math.abs(read.offTop) <= 2 && Math.abs(read.offLeft) <= 2 && read.sizeMatch && read.drawn;
      check('m4l the live picture is on screen: a card turns where it is seen, and Enlarge shows the model',
        onPicture(cardBefore) && onPicture(cardAfter) && cardBefore.sig !== cardAfter.sig && onPicture(enlarged),
        JSON.stringify({ cardBefore: cardBefore && { ...cardBefore, sig: undefined }, turned: cardBefore && cardAfter ? cardBefore.sig !== cardAfter.sig : null, cardAfter: cardAfter && { ...cardAfter, sig: undefined }, enlarged: enlarged && { ...enlarged, sig: undefined } }));

      /*
       * START SAYS WHICH ROW IT WILL OPEN, and opens that one. It used to open the first UNFINISHED
       * row whatever was highlighted, with a label that said "the first item" (now "file") either way - and with
       * the rail's buttons inert, that made rows reachable only in list order: a flagged row in the
       * middle of a case could not be opened until every row above it was finished or removed.
       *
       * The label is the cheap half of the check and it is the one that would have caught it: no
       * navigation, no detection, just the press's own scope stated on the press.
       */
      const startLabelFirst = await page.locator('[data-ui="items-start"]').innerText();
      await page.locator('.items-row').nth(1).click();
      await d.idle(300);
      const startLabelPicked = await page.locator('[data-ui="items-start"]').innerText();
      check('m4f Start names what it will open, and a chosen row is what it opens',
        /first/i.test(startLabelFirst) && !/first/i.test(startLabelPicked) && startLabelPicked.trim().length > 0,
        `label with nothing chosen ${JSON.stringify(startLabelFirst)}, with row 2 chosen ${JSON.stringify(startLabelPicked)}`);

      // Remove takes one row off and leaves the rest; the count follows the same rule the press does.
      await page.locator('.items-row .remove').first().click();
      await d.idle(500);
      check('m5 Remove takes off one row and the count follows',
        (await page.locator('.items-row').count()) === 2 && /2 files left/.test(await page.locator('.items-left').innerText()),
        `rows ${await page.locator('.items-row').count()}, ${await page.locator('.items-left').innerText()}`);

      /*
       * STARTING A ROW READS THAT ROW. The press used to `return` before `startDentalAligner`, and
       * nothing else starts the read - the auto-start effect fires only on a profile CHANGE while
       * already loading. So the operator arrived at Step 1's "choose a file" prompt with the row's
       * model already on the plate, and the way on was a different control entirely.
       *
       * Asserting the ABSENCE of the prompt is the point: the badge said "Step 1" in both the broken
       * and the fixed app, so a check that read only the badge would have passed throughout.
       */
      await page.locator('[data-ui="items-start"]').click();
      /*
       * WAIT FOR EITHER ENDING, NEVER FOR THE TRANSIENT BADGE. These rows are cubes, so the batch
       * answered "No rim found" for every one of them (`m4b`), and Step 1 answers that state by
       * handing straight over to rim drawing. "Step 1" is therefore a state the app passes THROUGH,
       * and the comment on `m9` above records why: the badge is written as soon as the dock mounts,
       * before the model is handed over.
       *
       * Waiting on it alone is the bug this comment exists to stop coming back. `waitForFunction`
       * polls on `requestAnimationFrame`, so a runner rendering through SwiftShader at a few frames
       * per second takes FEWER samples than a workstation, not more - a slow machine steps over a
       * transient instead of dwelling on it. That is why raising the cap from 30 s to CI's 120 s
       * changed nothing: the state had already come and gone, and the shard went red on a commit
       * that was fine. Sections `u` and `s` wait for either ending for this same reason.
       *
       * So WAIT FOR THE SETTLED STATE, NOT FOR WHICHEVER ARRIVES FIRST. The first fix here accepted
       * either ending, and section `s` already records why that is the wrong answer: *"a cube ALWAYS
       * fails orientation, so rim mode always opens: wait FOR it, rather than for whichever arrives
       * first"*. Accepting either leaves the sampling to decide which branch a machine exercises -
       * and it did: CI run 43542842937 reported `step-1` while the local probe reported
       * `rim-define`, so neither machine was testing what the other tested. One settled state, one
       * branch, same on every runner.
       *
       * Rim-define is also the STRONGER assertion, which is why it is the one to wait for. In the
       * broken app `startItem` returned before `startDentalAligner`, so the model was never read,
       * orientation never ran, and rim mode could NEVER open: the only reachable state was Step 1
       * with the "choose a file" prompt. So `inRim` is positive evidence that the read happened,
       * where the prompt's absence alone is only evidence that it was not asked for. Both are
       * asserted, and the broken app fails the first.
       *
       * No explicit timeout: this inherits `forSlowMachines`, 120 s on CI, because a cap below the
       * CI default can only ever be a false red. The failure is caught rather than thrown so a
       * regression reports as a FAIL line naming the state, not as a walk that died mid-section.
       */
      const startReachedRim = await page.waitForSelector('[data-ui="rim-why"]').then(() => true, () => false);
      const askedForFile = await page.getByText('Place the aligner file here').count();
      check('m5b Start opens the row and reads it, rather than asking for a file already on the plate',
        startReachedRim && askedForFile === 0,
        `rim panel ${startReachedRim}, "choose a file" prompts on screen ${askedForFile}, badge ${JSON.stringify((await page.locator('.edit-badge').textContent().catch(() => '')) ?? '')}`);

      /*
       * A DROP WHERE EVERY FILE IS REFUSED MUST NOT OPEN AN EMPTY PAGE. It used to: the switch was
       * unconditional, the auto-escape only fires when the unit count falls FROM above zero, and the
       * page had no Back - so the operator was stranded on a blank list. Two guards now, and this
       * checks the first: nothing arrived, so the Drop page stays.
       */
      await page.goto(url);
      await page.waitForSelector('.start-screen');
      await dropModels([{ name: 'bad-one.stl', text: 'solid x\nnot a mesh\n' }, { name: 'bad-two.stl', text: 'solid y\nalso not\n' }]);
      await d.idle(2500);
      /*
       * REWRITTEN, because the behaviour it asserted was right only while a refused file had nowhere
       * to go. It used to demand that an all-refused drop STAY on the Drop page - the fix for landing
       * on a BLANK list. Refused files are rows now, so the list is not blank: it names every file
       * that failed, which is the thing an operator dropping eight actually needs.
       *
       * NOTHING IS NAMED HERE, and nothing can be: every file was refused, so there are no rows to
       * carry a category. The call that used to sit here was a leftover from when a purpose press
       * was what triggered the import at all.
       */
      await page.waitForSelector('.items-page', { timeout: 60000 });
      const allRefused = await page.locator('.items-row--refused').allInnerTexts();
      check('m6 a drop where every file is refused opens the list and names them all',
        allRefused.length === 2 && allRefused.every((text) => /[Cc]ould not be read/.test(text))
        && (await page.locator('.items-row:not(.items-row--refused)').count()) === 0
        && (await page.locator('[data-ui="items-back"]').count()) === 1,
        `refused ${JSON.stringify(allRefused)}, good ${await page.locator('.items-row:not(.items-row--refused)').count()}`);
      /*
       * And the second guard: the page always has a way out. TWO files, because ONE goes straight
       * into the flow and never reaches the list - the first version of this check dropped one, found
       * no page, and passed through its own escape clause. A check that passes when the thing it
       * examines is absent examines nothing.
       */
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await dropModels([{ name: 'good-a.stl', text: cube }, { name: 'good-b.stl', text: cube }]);
      await answerCase(page);
      await page.waitForSelector('.items-page', { timeout: 180000 });
      check('m7 the Items page always offers a way back',
        (await page.locator('[data-ui="items-back"]').count()) === 1,
        `rows ${JSON.stringify(await page.locator('.items-row .name').allInnerTexts())}, back ${await page.locator('[data-ui="items-back"]').count()}`);

      /*
       * A REFUSED FILE IS A ROW, naming WHICH one failed. The status line can say only one thing, so a
       * drop of eight with two bad files named one and lost the other. `verdictOfRefusal` had no
       * production caller before this, which is why two of the five row sentences were text for rows
       * that could not exist.
       */
      // Back to Drop first: m6 left the Items page up, and `dropModels` dispatches onto `.start-screen`.
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await dropModels([
        { name: 'fine-a.stl', text: cube },
        { name: 'broken.stl', text: 'solid x\nnot a mesh\n' },
        { name: 'fine-b.stl', text: cube },
      ]);
      await answerCase(page);
      await page.waitForSelector('.items-page', { timeout: 180000 });
      await d.idle(1500);
      const refusedRows = await page.locator('.items-row--refused').allInnerTexts();
      check('m8 a bad file among good ones is a row that names it, beside the two that imported',
        refusedRows.length === 1 && /broken\.stl/.test(refusedRows[0] ?? '')
        && /[Cc]ould not be read/.test(refusedRows[0] ?? '')
        && (await page.locator('.items-row:not(.items-row--refused)').count()) === 2,
        `refused ${JSON.stringify(refusedRows)}, good rows ${await page.locator('.items-row:not(.items-row--refused)').count()}`);

      /*
       * m9 AND m10 LEFT WITH THE RAIL (2026-11-18). Both pressed its buttons: m9 that a press
       * reaches the flow at all (`ToolRail` destructured `onPick` and never called it, and no
       * document review caught it), m10 that the PRESSED tool is what opens rather than Step 1 every
       * time. Neither claim has a surface to make it on any more - the deck opens a row at the start
       * of its flow and that is the only way in, which `m5b` and `m8` already walk.
       *
       * The defect they recorded is not forgotten: it is in
       * `mixomesh/port/mixosupports/toolrail/README.md` with the component, so whoever mounts the
       * rail inside a flow re-reads why its handler must be walked rather than reviewed.
       */
      /*
       * m11: A DROP LANDS ON THE DECK, WITH THE PURPOSE UNANSWERED — the entry's invariant (owner's
       * ruling, 2026-11-18: *one destination*).
       *
       * WHAT IT REPLACED, and why the replacement is a different shape. m11 used to prove that "Any
       * model" kept the files the Drop page had COUNTED (audit MIXO-06): the page held a batch in a
       * ref, counted it on screen as "8 files ready", and two of the four purpose keys released it
       * while the other two discarded it silently. That fault is now impossible rather than guarded.
       * Nothing is held: a drop is imported on the spot, so there is no batch for a key to drop. The
       * rule worth checking moved with it - that the drop ARRIVES, that the deck is what opens, and
       * that nothing has been detected against a guessed purpose.
       *
       * It has to be checked here and not in the suite: `environment: 'node'` with
       * `renderToStaticMarkup` cannot drop a file or click a key.
       */
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await dropModels([{ name: 'any-one.stl', text: cube }, { name: 'any-two.stl', text: cube }, { name: 'any-three.stl', text: cube }]);
      // The DECK, not the flow and not the bench, whatever the count.
      const onDeck = await page.waitForSelector('[data-ui="items-unanswered"]', { timeout: 120000 }).then(() => true, () => false);
      const deckRows = await page.locator('.items-row').count();
      /*
       * AND NOTHING RAN. The purpose is what `dentalOrient` is given, so a detector that started
       * before any file was named could only have started on a guess - which is the defect this
       * screen was rebuilt to remove. An absent primary is that rule on the controls: nothing offers
       * to start work nobody has described. Every row carries its own naming control.
       */
      const noGuess = (await page.locator('[data-ui="items-progress"]').count()) === 0
        && (await page.locator('[data-ui="items-start"]').count()) === 0
        && (await page.locator('[data-ui^="items-purpose-"]').count()) >= 3;
      check('m11 a drop of three lands on the deck unnamed, with a control on each row and nothing detected on a guess',
        onDeck && deckRows === 3 && noGuess,
        `unnamed line ${onDeck}, rows ${deckRows}, controls-and-nothing-ran ${noGuess}`);

      /*
       * m11b: NAMING THEM IS WHAT STARTS THE WORK. The other half of the same rule - a gate that
       * never opens is indistinguishable from a broken screen, and this says which it is. `Set all`
       * is the one press that names a whole stage case.
       */
      await answerCase(page);
      const ranAfterAnswer = await page.waitForFunction(
        () => document.querySelector('[data-ui="items-start"]') !== null, null, { timeout: 180000 },
      ).then(() => true, () => false);
      check('m11b naming the files is what lets the case start',
        ranAfterAnswer && (await page.locator('[data-ui="items-unanswered"]').count()) === 0,
        `start key ${ranAfterAnswer}, still unnamed ${await page.locator('[data-ui="items-unanswered"]').count()}`);

      /*
       * m12: AUTO-GEN, END TO END, ON THE REAL ALIGNER AND THROUGH THE FRONT DOOR.
       *
       * The queue is five engine jobs chained by `src/autoGen/pipeline.ts` - orient, print-angle
       * scan, support area, angle confirm, tip placement - and every decision in it is taken by
       * `src/dental/stages.ts`, the same functions the step screens call. A node test proves the
       * chain runs and repeats itself exactly (`pipeline.real.test.ts`); it cannot prove the DECK
       * drives it, because the queue is React and the card is a screen. This is that half.
       *
       * THE CUBES ABOVE CANNOT CARRY THIS CHECK, which is why it drops its own file. A cube has no
       * rim, so auto-gen on one correctly refuses at the first job - proving the stop path and
       * nothing about the happy one. `PUBLIC_ALIGNER` is the real reference scan the x section walks
       * by hand.
       *
       * WHAT IS STILL NOT PROVED HERE, said rather than left to be assumed: that the supports are
       * the SAME ones the editor would have built. That wants the same file walked by hand and
       * auto-generated side by side, and the hand walk lives in another section with its own entry
       * (`x` enters at Step 1 and never passes the deck). It is written down in
       * `docs/design.md#2026-11-18-card-deck-plan` as the open half, with parity held meanwhile by
       * both paths calling one implementation.
       */
      /*
       * THE DROP PAGE, NOT THE BENCH. `enterEditor` presses "Any model", which is the answer "these
       * are plain models" - its drop imports straight onto the plate and never shows a card at all.
       * The deck is what the START page's own picker leads to, at every file count (`m11`).
       */
      await page.goto(url);
      await page.waitForSelector('[data-ui="start-drop"]', { timeout: 60000 });
      await page.setInputFiles('[data-ui="start-drop"] input[type=file]', [PUBLIC_ALIGNER]);
      await page.waitForSelector('.items-page', { timeout: 180000 });
      await answerCase(page);
      /*
       * THE KEY IS ABSENT UNTIL THE CARD MAY USE IT (owner's ruling 4), so waiting for it IS the
       * assertion that detection finished and came back clean. A greyed key would have let this
       * check pass on a card the queue would refuse.
       */
      const genKey = page.locator('[data-ui^="items-autogen-unit-"]').first();
      const offered = await genKey.waitFor({ state: 'visible', timeout: 300000 }).then(() => true, () => false);
      /*
       * m12h: BEFORE ITS FIRST PRESS A CARD SHOWS ONE THING TO DO (owner's review, 2026-12-02: "should only be an auto
       * gen button highlighted"): no Angle / Area / Supports marks, Auto-gen wearing the primary style, and the ID label
       * typed on the card itself goes into the unit's settings, filtered as the Supports step filters it.
       */
      const firstPress = { marks: -1, primary: false, label: '' };
      if (offered) {
        firstPress.marks = await page.locator('[data-ui^="items-stage-"]').count();
        firstPress.primary = await genKey.evaluate((node) => node.classList.contains('primary'));
        const labelBox = page.locator('[data-ui^="items-label-unit-"]').first();
        await labelBox.fill('u1-a');
        await d.idle(300);
        // The box is CONTROLLED by the unit's own settings (`resolveSettings(unit.settings).labelText`), so what it shows
        // after the fill is what the scene now holds. readProps cannot say: the deck mounts no viewport to read.
        firstPress.label = await labelBox.inputValue();
      }
      check('m12h before its first press a card shows only a highlighted Auto-gen, and its ID label is typed on the card',
        offered && firstPress.marks === 0 && firstPress.primary && firstPress.label === 'U1-A', JSON.stringify(firstPress));
      /*
       * m12g: A FAILED RUN TAKES ITS OWN AREA BACK, SO RETRY STAYS (UX sweep D5, Codex R7). The pipeline writes the area
       * BEFORE the supports, so a run that failed at placement used to leave a card that read as Step 2 work - no
       * Auto-gen key, "Step 2 in progress" - for work nobody did. `__faultJobKind` fails exactly the placement job.
       */
      const failedRun = { crashed: 0, stopped: false, inProgressWords: -1, keyBack: false };
      if (offered) {
        await page.evaluate(() => { window.__faultJobSeen = 0; window.__faultJobKind = 'dental-place'; });
        await genKey.click();
        failedRun.stopped = await page.waitForFunction(
          // The run's stop is now the Supports stage mark failing, with its reason under the marks (round 19, 2026-11-30).
          () => document.querySelector('[data-ui^="items-stage-supports-"]')?.classList.contains('stage--fail') ?? false,
          null, { timeout: 300000 }).then(() => true, () => false);
        failedRun.crashed = await page.evaluate(() => { window.__faultHold = undefined; window.__faultJobKind = undefined; return window.__faultJobSeen; });
        await d.idle(1500);
        failedRun.inProgressWords = await page.locator('[data-ui^="items-inprogress-"]').count();
        failedRun.keyBack = await genKey.isVisible().catch(() => false);
      }
      check('m12g an Auto-gen run that fails at placement takes its area back: no "Step 2 in progress", and Auto-gen is offered again',
        failedRun.crashed === 1 && failedRun.stopped && failedRun.inProgressWords === 0 && failedRun.keyBack, JSON.stringify(failedRun));
      if (offered) await genKey.click();
      // A finished run is the Supports mark, whose name carries the count ("94 supports: ...") since round 19.
      const supportsMark = () => page.locator('[data-ui^="items-stage-supports-"]').first();
      const placed = offered && await page.waitForFunction(
        () => /\d+ supports/.test(document.querySelector('[data-ui^="items-stage-supports-"]')?.getAttribute('aria-label') ?? ''),
        null, { timeout: 600000 },
      ).then(() => true, () => false);
      const openKey = page.locator('[data-ui^="items-open-unit-"]').first();
      const openLabel = (await openKey.count()) > 0 ? await openKey.innerText() : '';
      /*
       * AND THE KEY IS GONE AFTERWARDS. A second press re-runs the pipeline, whose first act is to
       * turn the model - a re-orient, which DELETES the supports and the hand edits keyed to them,
       * with nothing asked. The interactive path asks before it does that; this key did not. It is
       * the one way this queue could destroy work in silence, so its absence is asserted rather
       * than assumed. (Fable found it in review; I had watched it happen and read it as the cancel.)
       */
      const keyGone = (await page.locator('[data-ui^="items-autogen-unit-"]').count()) === 0;
      check('m12 Auto-gen builds a card\u2019s supports without opening it, then offers to EDIT them and will not run again',
        placed && /edit/i.test(openLabel) && keyGone,
        `key offered ${offered}, chip "${await page.locator('[data-ui^="items-detect-"]').first().innerText().catch(() => '')}"`
        + `, supports mark "${await supportsMark().getAttribute('aria-label').catch(() => '')}", open key "${openLabel}", key gone ${keyGone}`);
      /*
       * m12i: THE STAGES ARE ONE BUTTON GROUP OF FOUR, RIM FIRST (owner, 2026-12-02: "the three stages are not obvious as
       * button group" and "maybe the rim should be a seperate step"; round 38). Read by role and order, not by look.
       */
      const stageRow = await page.locator('[data-ui^="items-stage-"]').evaluateAll((nodes) => nodes.map((node) =>
        `${node.getAttribute('data-ui')?.split('-')[2]}:${['pass', 'warn', 'fail'].find((state) => node.classList.contains(`stage--${state}`)) ?? 'none'}`));
      const stageGroups = await page.locator('.items-row .stages[role="group"]').count();
      check('m12i a built card’s stages are one button group of four, Rim first and passed',
        placed && stageGroups === 1 && stageRow.length === 4 && stageRow[0] === 'rim:pass' && stageRow[1]?.startsWith('angle:'),
        JSON.stringify({ stageGroups, stageRow }));
      /*
       * m12j: THE FOUR MARKS FIT THE NARROWEST CARD, IN EVERY LANGUAGE (UX sweep A6). Side by side they needed 196px of a
       * 156px group in English and the box shrank under its text without a sign - "Supports" lost its "s" and the 13px
       * icons quietly became 10px - so this reads the GEOMETRY, not a class: no mark wider inside than its box, no icon
       * squeezed, the group not scrolled. The card is pinned to 176px (the grid's minimum) for the reading only.
       */
      const fitByLang = placed ? await page.evaluate(async () => {
        const pin = document.createElement('style');
        pin.textContent = '.items-row { width: 176px !important; max-width: 176px !important; }';
        document.head.append(pin);
        const select = document.querySelector('header select');
        const pick = async (label) => {
          const option = [...(select?.options ?? [])].find((candidate) => candidate.textContent.includes(label));
          if (!select || !option) return false;
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 300));
          return true;
        };
        const read = {};
        for (const label of ['English', '日本語', '繁體中文']) {
          if (!await pick(label)) { read[label] = 'no language key'; continue; }
          const group = [...document.querySelectorAll('.items-row .stages')].find((node) => node.querySelectorAll('.stage').length === 4);
          if (!group) { read[label] = 'no group of four'; continue; }
          const marks = [...group.querySelectorAll('.stage')];
          read[label] = {
            group: `${group.scrollWidth}/${group.clientWidth}`,
            clipped: marks.filter((mark) => mark.scrollWidth > mark.clientWidth).map((mark) => mark.textContent.trim()),
            squeezed: marks.filter((mark) => { const icon = mark.querySelector('.stage-icon'); return icon && icon.getBoundingClientRect().width < 12.5; }).map((mark) => mark.textContent.trim()),
          };
        }
        await pick('English');
        pin.remove();
        return read;
      }) : {};
      check('m12j the four stage marks fit a 176px card in English, Japanese and Chinese, nothing clipped or squeezed',
        placed && Object.values(fitByLang).length === 3 && Object.values(fitByLang).every((one) => typeof one === 'object'
          && one.clipped.length === 0 && one.squeezed.length === 0 && Number(one.group.split('/')[0]) <= Number(one.group.split('/')[1])),
        JSON.stringify(fitByLang));

      /*
       * m12b: AND IT OPENS AT STEP 3 (owner's ruling 2). Not a nicety: Step 1 is the ORIENT step and
       * entering a re-orient DELETES the supports already built, so the ordinary door would destroy
       * exactly the work this card was pressed to show. The counts are read because a Step 3 with no
       * supports in it is the same screen as a Step 3 with them.
       */
      let atStep3 = false;
      let tally = { auto: -1, manual: -1, removed: -1 };
      if (placed) {
        await openKey.click();
        /*
         * SINCE 2026-11-28 THE SCREEN IS EDIT, NOT "SUPPORTS · 3 / 3" (docs/EDIT-WORKFLOW-PLAN.md section 7): a built
         * file opens on one screen with no step number and no Back, ending with Done or Discard changes. Waiting for
         * the Done key, not the word, so a translation cannot make this pass or fail.
         */
        atStep3 = await page.waitForFunction(
          () => Boolean(document.querySelector('[data-ui="edit-done"]')) && /editing/i.test(document.querySelector('.edit-badge')?.textContent ?? ''),
          null, { timeout: 120000 },
        ).then(() => true, () => false);
        if (atStep3) tally = await d.counts();
      }
      // Carried to section `x`, which walks the SAME model by hand and compares (see `autoGenTally`).
      if (atStep3 && tally.auto > 0) autoGenTally = tally;
      const stepKeys = await page.locator('.dental-footer [data-ui="denture-review-back"], .dental-footer .back-key').count();
      check('m12b an auto-generated card opens in Edit with the supports the queue built: no step number, no Back, never Step 1',
        atStep3 && tally.auto > 0 && tally.manual === 0 && stepKeys === 0
        && !/· \d+ \/ \d+/.test(await page.locator('.edit-badge').innerText().catch(() => '')),
        `badge "${await page.locator('.edit-badge').innerText().catch(() => '')}", counts ${JSON.stringify(tally)}, step keys ${stepKeys}`);

      /*
       * m12b2: DETECT AGAIN INSIDE EDIT'S RIM DETOUR RUNS (owner, 2026-11-29: it was greyed - "a dead button"; the fix is
       * App.tsx `checkDetectedRim`). Until now only `rimStage.test.ts` held it, on the registry, so the press reaching the
       * worker and the line coming back were never seen. Edit rim from Edit's earlier choices, Detect again, then the
       * settled line - one of the three answers `rimCheckText` gives, never the transient "Detecting..." - and Edit rim
       * still open; Cancel then goes back to Edit with nothing changed, so m12c below meets the card it always met.
       */
      let detour = { entered: false, line: '', stillRim: false, back: false };
      if (atStep3) {
        await page.locator('[data-ui="earlier-enter"]').click();
        detour.entered = await page.waitForFunction(() => /Edit rim/.test(document.querySelector('.edit-badge')?.textContent ?? ''), null, { timeout: 30000 })
          .then(() => true, () => false);
        if (detour.entered) {
          const settled = () => page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
          await page.locator('[data-ui="rim-detect"]').click();
          detour.line = await page.waitForFunction(() => /same rim|no rim this time|different rim/.test(document.querySelector('footer strong')?.innerText ?? ''),
            undefined, { timeout: 120000 }).then(settled, settled);
          detour.stillRim = /Edit rim/.test(await page.locator('.edit-badge').innerText().catch(() => ''));
          await page.locator('[data-ui="rim-cancel"]').click();
          detour.back = await page.locator('[data-ui="edit-done"]').waitFor({ timeout: 30000 }).then(() => true, () => false);
          await d.idle(800);
        }
      }
      check('m12b2 Detect again inside the Edit rim detour runs, says what it found, and Cancel goes back to Edit',
        detour.entered && /Detection found (the same rim|no rim this time|a different rim)/.test(detour.line) && detour.stillRim && detour.back,
        JSON.stringify(detour));

      /*
       * m12c: EVERY WAY OUT OF EDIT SAYS WHAT HAPPENED TO THE WORK, AND DOES IT (owner, 2026-11-28: "user may
       * accidently jsut exit without know if edits were saved or discarded"). One setting changed, then Discard
       * changes: it must ASK, say "discarded", and the reopened file must have the setting back. The same change,
       * then Done: it must say "kept", and the reopened file must still have it. Raft is the setting because it is a
       * plain switch whose state reads back exactly; the original is restored at the end so nothing downstream moves.
       */
      let edit = { asked: false, discardSaid: '', restored: false, doneSaid: '', kept: false };
      if (atStep3) {
        const raftBox = page.locator('[data-ui="aligner-raft-control"] input');
        const lastLine = async () => (await page.locator('footer').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
        const reopen = async () => { await openKey.click(); await page.locator('[data-ui="edit-done"]').waitFor({ timeout: 120000 }); await d.idle(800); };
        const raft0 = await raftBox.isChecked();
        await raftBox.click();
        await d.idle(2500);
        await page.locator('[data-ui="edit-discard"]').click();
        edit.asked = await page.locator('[data-ui="discard-ask-question"]').isVisible().catch(() => false);
        await page.locator('[data-ui="discard-ask-confirm"]').click();
        await d.idle(1200);
        edit.discardSaid = /Changes discarded on/.test(await lastLine()) ? 'discarded' : await lastLine();
        await reopen();
        edit.restored = (await raftBox.isChecked()) === raft0;
        await raftBox.click();
        await d.idle(2500);
        await page.locator('[data-ui="edit-done"]').click();
        await d.idle(1200);
        edit.doneSaid = /Changes kept on .* Save project/.test(await lastLine()) ? 'kept' : await lastLine();
        await reopen();
        edit.kept = (await raftBox.isChecked()) !== raft0;
        // Back as it was, through Done, so the rest of the walk meets the card it always met.
        await raftBox.click();
        await d.idle(2500);
        await page.locator('[data-ui="edit-done"]').click();
        await d.idle(800);
      }
      check('m12c Edit says what it did: Discard asks, says discarded and restores; Done says kept and keeps',
        edit.asked && edit.discardSaid === 'discarded' && edit.restored && edit.doneSaid === 'kept' && edit.kept,
        JSON.stringify(edit));

      /*
       * m12d: AFTER DONE THE DECK IS A DECK (UX sweep D1, 2026-11-29). Done used to leave the dental session live under
       * the deck, which refused a dropped file with "Use the dental step controls" - on a screen with none, right after
       * Done had said "Save project". A real drop (the drag events, as a hand makes them) must import, and the header
       * Exit - which acted on the file no longer on screen - must be gone.
       */
      const rowsBefore = await page.locator('.items-row').count();
      const exitOnDeck = await page.locator('header button', { hasText: /^Exit$/ }).count();
      await page.evaluate(async () => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(684)], 'after-done.stl'));
        const target = document.querySelector('.items-page') ?? document.body;
        for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      });
      await d.idle(2500);
      const refused = /Use the dental step controls/.test(await page.locator('footer').last().innerText().catch(() => ''));
      const rowsAfter = await page.locator('.items-row').count();
      /*
       * m12e: REMOVE ON A BUILT CARD ASKS WHAT IT MEANS (Fable's ruling P5a, 2026-11-29): its supports, or the file.
       * Remove supports keeps the file on the deck, unbuilt, and says so; nothing is taken off the list.
       */
      let removeAsk = { asked: false, rows: [0, 0], unbuilt: false, said: false };
      let unsavedChip = { built: '', afterRemove: -1 };
      if (atStep3) {
        const card = page.locator('.items-row', { has: page.locator('[data-ui^="items-open-unit-"]', { hasText: /edit/i }) }).first();
        // m12f, read here: a built file no Save project holds wears "Not saved" (Fable, P5b).
        unsavedChip.built = await card.locator('[data-ui^="items-unsaved-"]').innerText().catch(() => '');
        const rows0 = await page.locator('.items-row').count();
        await card.locator('[data-ui^="items-remove-"]').click();
        removeAsk.asked = await page.locator('[data-ui="remove-ask-question"]').isVisible().catch(() => false);
        await page.locator('[data-ui="remove-ask-supports"]').click().catch(() => {});
        await d.idle(800);
        removeAsk.rows = [rows0, await page.locator('.items-row').count()];
        removeAsk.unbuilt = (await page.locator('[data-ui^="items-open-unit-"]', { hasText: /edit/i }).count()) === 0;
        removeAsk.said = /Supports removed from .+ The model is still here/.test((await page.locator('footer').last().innerText().catch(() => '')).replace(/\s+/g, ' '));
        // With its work gone the file has nothing to lose, so the chip goes too.
        unsavedChip.afterRemove = await page.locator('[data-ui^="items-unsaved-"]').count();
      }
      check('m12f a built file no Save project holds says "Not saved"; with no work left the chip goes',
        unsavedChip.built === 'Not saved' && unsavedChip.afterRemove === 0, JSON.stringify(unsavedChip));
      check('m12e Remove on a built card asks; Remove supports keeps the file, unbuilt, and says so',
        removeAsk.asked && removeAsk.rows[0] === removeAsk.rows[1] && removeAsk.unbuilt && removeAsk.said, JSON.stringify(removeAsk));
      check('m12d after Edit Done the deck takes a dropped file, and no header Exit acts on the file left behind',
        atStep3 && rowsAfter === rowsBefore + 1 && !refused && exitOnDeck === 0,
        `rows ${rowsBefore} -> ${rowsAfter}, refused ${refused}, header Exit ${exitOnDeck}`);

      /*
       * m13: "ANY MODEL" ON ONE CARD (owner 2026-11-30, round 23 - no type). A slab standing on its edge is answered Any
       * model on its own card, and the card's Auto-gen lays it flat and supports it anywhere: its marks are Angle and
       * Supports, both passed, with no Area mark, and the card stays bright (an Any model card has no "finished" step).
       */
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await page.setInputFiles('[data-ui="start-drop"] input[type=file]', [SLAB_ON_EDGE]);
      await page.waitForSelector('.items-page', { timeout: 60000 });
      const anyCard = page.locator('.items-row').first();
      await anyCard.locator('[data-ui$="-category-key"]').click();
      await page.locator('[data-ui$="-category-option-any"]').first().click();
      await anyCard.locator('[data-ui^="items-any-autogen-"]').click({ timeout: 20000 }).catch(() => {});
      await page.waitForFunction(() => document.querySelector('[data-ui^="items-stage-supports-"]')?.classList.contains('stage--pass') ?? false,
        null, { timeout: 180000 }).catch(() => {});
      const anyMarks = await page.locator('[data-ui^="items-stage-"]').evaluateAll((nodes) => nodes.map((node) => `${node.getAttribute('data-ui')?.split('-')[2]}:${node.className}`));
      const anyFaded = await anyCard.evaluate((node) => node.classList.contains('items-row--done'));
      check('m13 an Any model card’s Auto-gen lays it flat and supports it: Angle and Supports pass, no Area, not faded',
        anyMarks.length === 2 && anyMarks.every((mark) => /stage--pass/.test(mark)) && !anyMarks.some((mark) => mark.startsWith('area')) && !anyFaded,
        `marks ${JSON.stringify(anyMarks)}, faded ${anyFaded}`);

      /*
       * m13c: A TYPE PICKED ON A SUPPORTED ANY MODEL CARD ASKS FIRST (review 2026-12-01). The supports are removed by the
       * type change, and `holdsTypedWork` never counts generic supports, so the card lost them with no question and no
       * Undo. Cancel must keep them.
       */
      await anyCard.locator('[data-ui$="-category-key"]').click();
      await page.locator(`[data-ui$="-category-option-${ALIGNER_TYPE_ID}"]`).first().click();
      const asked = await page.locator('[data-ui="type-ask-question"]').isVisible({ timeout: 5000 }).catch(() => false);
      if (asked) await page.locator('[data-ui="type-ask-cancel"]').click();
      const kept = await page.locator('[data-ui^="items-stage-supports-"]').first().evaluate((node) => node.classList.contains('stage--pass')).catch(() => false);
      check('m13c a type picked on a supported Any model card asks first, and Cancel keeps its supports',
        asked && kept, `asked ${asked}, supports kept ${kept}`);

      /*
       * m14: AN ALIGNER REFUSED AS AN UNSOUND MESH IS CLEANED AND READ (round 33, repair on refusal only). The reference
       * with one collapsed triangle on an edge - the real scans' blemish (`scripts/fixtures/refused-aligner.mjs`) - is
       * refused by the engine as it comes; the batch check takes the collapsed triangle out, orients it, and the card
       * says what it did. Without the cleaning the Angle mark fails.
       */
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await page.setInputFiles('[data-ui="start-drop"] input[type=file]',
        [{ name: 'refused-aligner.stl', mimeType: 'model/stl', buffer: refusedAlignerBytes() }]);
      await page.waitForSelector('.items-page', { timeout: 60000 });
      const refusedCard = page.locator('.items-row').first();
      await refusedCard.locator('[data-ui$="-category-key"]').click();
      await page.locator(`[data-ui$="-category-option-${ALIGNER_TYPE_ID}"]`).first().click();
      await page.waitForFunction(() => /zero-area triangles/.test(document.querySelector('.stage-reason')?.textContent ?? '')
        || document.querySelector('[data-ui^="items-stage-angle-"]')?.classList.contains('stage--fail'), null, { timeout: 180000 }).catch(() => {});
      const cleanedLine = await page.locator('.stage-reason').first().textContent().catch(() => '');
      /*
       * ORIENTED, read through Auto-gen since round 37: before a card's first press its marks are hidden (owner's review,
       * 2026-12-02), and the Auto-gen key appears only on a card that oriented cleanly (`autoGen/eligibility.ts`). A
       * failed Angle mark, which a card Auto-gen may not run on still shows, is the opposite answer.
       */
      const offeredGen = await page.locator('[data-ui^="items-autogen-unit-"]').count();
      const angleFailed = await page.locator('[data-ui^="items-stage-angle-"].stage--fail').count();
      check('m14 an aligner refused as an unsound mesh is cleaned, oriented, and its card says so',
        /^Turned upright after removing zero-area triangles from the mesh \(1\)/.test(cleanedLine ?? '') && offeredGen === 1 && angleFailed === 0,
        `line ${JSON.stringify(cleanedLine)}, Auto-gen offered ${offeredGen}, angle failed ${angleFailed}`);
    }

    /*
     * q. FAULT INJECTION: G2 (replay) and G4 (two actors on one scarce resource).
     *
     * WHY THIS SECTION EXISTS. `docs/reviews.md#2026-11-09-wiring-walk-dental-flow` mapped every
     * connection of the deck -> flow -> deck journeys and then graded every gap-register row READ.
     * A register where every row is READ is a code review, by that doctrine's own rule, and these
     * are the two faults its own "what runs next" named as the floor. They are run here through the
     * FRONT DOOR - the file input, the purpose button, the row's own controls - because a fault
     * injected through an internal call proves the function and not the wiring.
     *
     * THE ONLY TWO ACCEPTABLE OUTCOMES, for every check below: the system recovers by itself to a
     * state every observer agrees on, or the problem is on the operator's screen in words they can
     * act on. A silent wrong state passes neither, and a status line the next message replaces is
     * not a screen - q2 is exactly that case.
     *
     * ONE CHECK PER CLAIM. q1 asks whether the ledger admitted one; q2 asks whether the loser is
     * still accountable afterwards. The first can pass while the second fails, which is the whole
     * reason they are not one check.
     */
    if (runs('q')) {
      currentSection = 'q';
      const qCube = cubeStl();
      const dropOnStart = (names) => page.evaluate(({ files }) => {
        const transfer = new DataTransfer();
        for (const file of files) transfer.items.add(new File([file.text], file.name));
        document.querySelector('.start-screen').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      }, { files: names });
      /** Three cubes on the deck, ready for a replay to be aimed at. */
      const threeRowDeck = async () => {
        await page.goto(url);
        await page.waitForSelector('.start-screen', { timeout: 60000 });
        await dropOnStart([{ name: 'q-one.stl', text: qCube }, { name: 'q-two.stl', text: qCube }, { name: 'q-three.stl', text: qCube }]);
        await answerCase(page);
        await page.waitForFunction(() => document.querySelectorAll('.items-row').length === 3, null, { timeout: 180000 });
      };

      /*
       * G4.1 - TWO ACTORS ON THE PLATE QUOTA. The plate holds at most the runtime's refusal limit
       * (6M triangles, `host/core/budget.refusalLimit`), and `src/core/plateLedger.ts` exists so
       * that two imports in flight count each other rather than each believing the plate has room.
       * Its own unit test proves the CLASS; this proves the CONNECTION, which is a different claim:
       * the ledger is only reached if `useImportFiles` opens a reservation and holds on it before
       * it parses, and only the front door shows whether it does.
       *
       * THE FIXTURE IS TWO COPIES OF ONE 3.19M-TRIANGLE MESH. Each alone fits (3.19M < 6M); the
       * pair does not (6.39M > 6M). The refusal is decided from the binary STL's 84-byte header
       * before a single triangle is parsed, so the loser costs nothing and only the winner pays for
       * a read - which is what makes a 6M-triangle fault injection affordable at all.
       *
       * TWO `setInputFiles` CALLS, NOT ONE WITH TWO FILES. One call with both files is a single
       * drop: it shares one reservation, and a file that is refused never raises what the drop is
       * holding - so the two files would not contend and the check would prove nothing. Playwright
       * resolves `setInputFiles` when the change event is dispatched, not when the app has
       * finished, so the second drop starts while the first is still inside its first await. That
       * is two actors on one ledger, which is the fault.
       */
      if (probes('q1')) {
      const heavy = heavyPlateFixture(note);
      await page.goto(url);
      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', [heavy]);
      await page.setInputFiles('.drop input[type=file]', [heavy]);
      /*
       * The loser's sentence is caught WHILE IT IS ON SCREEN. The winner's own success line
       * replaces it when its read finishes half a minute later, so a check that read the status
       * only at the end would record the refusal as never having been said. Catching it here and
       * reading it again at the end is what lets q1 and q2 disagree.
       */
      const refusalSaid = await page.waitForFunction(() => {
        const line = document.querySelector('footer strong')?.innerText ?? '';
        return /plate would hold/i.test(line) ? line : false;
      }, null, { timeout: 180000 }).then((handle) => handle.jsonValue(), () => '');
      await page.waitForFunction(() => /\b1 object\b/.test(document.querySelector('footer')?.innerText ?? ''), null, { timeout: 420000 }).catch(() => {});
      await d.idle(2500);
      const racedPlate = await d.props();
      const racedFooter = await d.footer();
      const racedStatus = await d.status();
      check('q1 G4 two drops in flight on one plate quota admit exactly one, and the loser is refused in words',
        racedPlate.units.length === 1 && /plate would hold/i.test(refusalSaid),
        `units on the plate ${racedPlate.units.length}, footer ${JSON.stringify((racedFooter.split('\n')[0] ?? '').trim())}, the refusal said ${JSON.stringify(refusalSaid)}`);
      /*
       * G4.1, SECOND CLAIM: IS THE LOSER STILL ACCOUNTABLE? The operator dropped two files and one
       * of them is not on the plate. A refusal that lived in the status line until the winner's
       * success replaced it leaves them with one object, a cheerful sentence, and no way to learn
       * that the second drop was refused or why. This is W-05's class reached from the import side:
       * the refusal reaches a line the next message overwrites, with no flag on anything that
       * stays.
       */
      const loserFlagged = await page.evaluate(() => ({
        refusalOnScreen: /plate would hold|was refused|could not be added/i.test(document.body.innerText),
        alerts: [...document.querySelectorAll('[role="alert"]')].map((node) => (node.textContent ?? '').trim()),
      }));
      check('q2 G4 the refused drop is still accountable once the plate has settled',
        loserFlagged.refusalOnScreen || loserFlagged.alerts.length > 0,
        `status now ${JSON.stringify(racedStatus)}, refusal still on screen ${loserFlagged.refusalOnScreen}, alerts ${JSON.stringify(loserFlagged.alerts)}`);
      }


      /*
       * G2.1 - THE PURPOSE PRESSED TWICE. The purpose press is what starts the import of a held
       * batch (`startDental` / `batchProfile`), so it is the deck journey's one replayable request:
       * a double click, a key repeat, or an impatient operator sends it twice. Exactly one effect
       * at every observer means three files give three rows, whatever the press count.
       *
       * Both presses go out in ONE `page.evaluate`, so they land in the same tick - two Playwright
       * clicks would be two tasks with a render between them, which is a different and weaker
       * fault.
       */
      if (probes('q3')) {
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await dropOnStart([{ name: 'r-one.stl', text: qCube }, { name: 'r-two.stl', text: qCube }, { name: 'r-three.stl', text: qCube }]);
      await page.waitForSelector('[data-ui^="items-purpose-"][data-ui$="-category-key"]', { timeout: 120000 });
      /*
       * WHAT THIS CHECK IS NOW ABOUT, because the fault it was written for cannot happen any more.
       *
       * It used to prove that the purpose key pressed twice imported the HELD batch once. The Drop
       * page kept the files in a ref and released them on the press, so two presses in one tick both
       * saw the same batch and both released it: three dropped files became six rows, each imported
       * twice. With the entry collapsed to one destination (owner's ruling, 2026-11-18) the files are
       * imported on the DROP, so there is no batch left for a press to release twice. The structure
       * replaced the guard, which is the better fix and the reason this check changed shape.
       *
       * The replay that remains is the detector's: the press is what queues every row, and a second
       * press in the same tick must not queue them again. `useBatchDetect` keeps a `started` set for
       * that, and nothing else proves it - duplicate QUEUEING shows up as rows detected twice, not as
       * duplicate rows, so the assertion is on the batch finishing with three sound rows.
       *
       * Both presses go out in ONE `page.evaluate`, so they land in the same tick - two Playwright
       * clicks would be two tasks with a render between them, which is a different and weaker fault.
       */
      /*
       * TWO ANSWERS IN ONE TICK, through the control the operator actually uses - a LISTBOX since
       * the category menu was hand-built to carry its pictures (owner, 2026-11-18). It replays by
       * dispatching `pointerdown` on the same option twice before React can render between them,
       * which is the same fault shape as the double press this check replaced: the first press
       * closes the menu, but inside one tick the node is still there to be pressed again.
       *
       * The count is returned and asserted because an earlier version of this hunted for a button
       * whose textContent was exactly "Aligner" and found none - the purpose keys carry more than
       * their label - so it reported `presses 0` and failed a check about the app on a fault in the
       * check. A replay test that never replayed is a vacuous pass and has to be able to say so.
       */
      /*
       * ON THE FIRST CARD'S OWN PICKER since "Set all to" was removed (owner, 2026-11-30: "pick one by one"). The fault
       * is the same: one answer delivered twice in a tick must queue that card's detection once, not twice.
       */
      const cardKey = page.locator('[data-ui^="items-purpose-"][data-ui$="-category-key"]').first();
      const cardUi = (await cardKey.getAttribute('data-ui')) ?? '';
      await cardKey.click();
      const optionUi = cardUi.replace(/-key$/, `-option-${ALIGNER_TYPE_ID}`);
      await page.waitForSelector(`[data-ui="${optionUi}"]`, { timeout: 20000 });
      const pressedTwice = await page.evaluate((ui) => {
        const option = document.querySelector(`[data-ui="${ui}"]`);
        if (!option) return 0;
        const fire = () => option.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        fire();
        fire();
        return 2;
      }, optionUi);
      await page.waitForFunction(() => document.querySelector('[data-ui="items-start"]') !== null, null, { timeout: 180000 }).catch(() => {});
      await d.idle(3000);
      const replayRows = await page.locator('.items-row').count();
      const replayNames = await page.locator('.items-row .name').allInnerTexts();
      // One detect line per row: a row queued twice settles twice and would show more.
      const detectLines = await page.locator('.items-row .detect').count();
      check('q3 G2 a card\u2019s type pressed twice in one tick detects it once',
        pressedTwice === 2 && replayRows === 3 && detectLines === 3 && new Set(replayNames).size === replayNames.length,
        `presses ${pressedTwice}, rows ${replayRows}, detect lines ${detectLines}, names ${JSON.stringify(replayNames)}`);
      }


      /*
       * G2.2 - REMOVE PRESSED TWICE ON ONE ROW. A destructive command replayed in one tick, and the
       * sharpest version of it: the second press lands on a DOM node the first press is about to
       * re-render. If the handler closed over a row INDEX, the replay takes the neighbour as well,
       * and the operator loses a row they never pointed at. `m3` proves every row is named for its
       * unit; this proves the press is too, which is the same rule one layer down.
       */
      if (probes('q4')) {
      await threeRowDeck();
      const beforeRemove = await page.locator('.items-row .name').allInnerTexts();
      await page.evaluate(() => {
        const remove = document.querySelectorAll('.items-row')[1]?.querySelector('.remove');
        remove?.click();
        remove?.click();
      });
      await d.idle(1500);
      const afterRemove = await page.locator('.items-row .name').allInnerTexts();
      const expectedAfterRemove = beforeRemove.filter((_, at) => at !== 1);
      check('q4 G2 Remove pressed twice in one tick takes off one row, not the neighbour as well',
        afterRemove.length === 2 && afterRemove.join('|') === expectedAfterRemove.join('|'),
        `was ${JSON.stringify(beforeRemove)}, now ${JSON.stringify(afterRemove)}, expected ${JSON.stringify(expectedAfterRemove)}`);
      }


      /*
       * G2.3 - A WORKER REPLY DELIVERED TWICE. The analysis worker's reply is the batch's and the
       * flow's only channel inward, and a duplicate message is the plainest thing a channel can do
       * wrong. `window.__replayWorker` re-dispatches every reply from the named worker a second
       * time WITHOUT swallowing the first, so each job settles and is then told again that it has
       * settled. Exactly one effect means three rows still carry three sentences and nothing on the
       * page throws.
       *
       * The console is read here rather than left to section `h`: `h` runs at the end of the whole
       * walk and would attribute a throw to whatever ran last. One check per claim.
       */
      if (probes('q5')) {
      const replayErrors = [];
      const onConsole = (message) => { if (message.type() === 'error') replayErrors.push(message.text()); };
      const onPageError = (error) => replayErrors.push(String(error));
      page.on('console', onConsole);
      page.on('pageerror', onPageError);
      await page.goto(url);
      await page.waitForSelector('.start-screen', { timeout: 60000 });
      await page.evaluate(() => { window.__replayWorker = 'analysisWorker'; });
      await dropOnStart([{ name: 'w-one.stl', text: qCube }, { name: 'w-two.stl', text: qCube }, { name: 'w-three.stl', text: qCube }]);
      await answerCase(page);
      await page.waitForFunction(() => document.querySelectorAll('.items-row').length === 3, null, { timeout: 180000 }).catch(() => {});
      const replayedSettled = await rowsSettled(page, 3);
      await d.idle(2000);
      const replayedLines = await page.locator('[data-ui^="items-detect-"]').allInnerTexts();
      const replayCount = await page.evaluate(() => window.__replayed ?? 0);
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      await page.evaluate(() => { window.__replayWorker = ''; });
      check('q5 G2 every analysis reply delivered twice settles each row once and throws nothing',
        replayCount > 0 && replayedSettled && replayedLines.length === 3 && replayErrors.length === 0,
        `replies redelivered ${replayCount}, rows settled ${replayedSettled}, lines ${JSON.stringify(replayedLines)}, console errors ${JSON.stringify(replayErrors)}`);
      }


      /*
       * G4.2 - TWO ACTORS ON ONE UNIT. The scarce resource on the deck is not a quota, it is the
       * ROW: the list owns it and the flow is about to take it. Remove and Start are aimed at the
       * same unit in the same tick, which is the editor's form of two workers claiming one job
       * (`browser-walks.md` §12, "two writers edit one object in the same frame").
       *
       * EITHER OUTCOME IS A PASS, and saying so is the point: the flow may refuse and stay on the
       * deck, or it may open the row the list still has. What fails is landing on NEITHER - and that
       * is the assertion, not a list of the bad screens I could think of.
       *
       * THE FIRST VERSION OF THIS CHECK FAILED THAT WAY AND PASSED ANYWAY. It looked for one named
       * third outcome - Step 1 with the "choose a file" prompt - and the run came back `rows 0,
       * badge "", units 2, active ""`: the deck shut, no step opened, two models on the plate and
       * nothing selected. Green, on the exact dead end the check existed to find. So the assertion
       * is now the POSITIVE one: after the contest the operator is on the deck (it has rows) or in a
       * step (the badge says so). A check that enumerates the bad states can only find the bad
       * states its author imagined.
       */
      if (probes('q6')) {
      await threeRowDeck();
      await page.locator('.items-row').nth(1).click();
      await d.idle(500);
      const contestedName = (await page.locator('.items-row .name').allInnerTexts())[1] ?? '';
      await page.evaluate(() => {
        document.querySelectorAll('.items-row')[1]?.querySelector('.remove')?.click();
        document.querySelector('[data-ui="items-start"]')?.click();
      });
      await d.idle(3000);
      /*
       * WHAT THE OPERATOR CAN SEE, AND WHAT THE SESSION THINKS, in one read.
       *
       * The first fix for this failed because it was written from a guess about which state the app
       * lands in. `session` walks the react tree for the props carrying `dentalStage` - the same
       * trick `readProps` uses for the viewport - and `screen` is the first of what is actually on
       * the page. Diagnose from a probe, not from a reading of the source (S10).
       */
      const contested = await page.evaluate(() => {
        const root = document.getElementById('root');
        const key = Object.keys(root).find((k) => k.startsWith('__reactContainer'));
        const stack = [root[key].stateNode?.current ?? root[key]];
        let session;
        while (stack.length) {
          const fiber = stack.pop();
          if (!fiber) continue;
          const props = fiber.memoizedProps;
          if (props && typeof props === 'object') {
            for (const value of Object.values(props)) {
              if (value && typeof value === 'object' && 'dentalStage' in value && 'mode' in value) session ??= { mode: value.mode, stage: value.dentalStage, aligner: value.dentalAligner, unitId: value.dentalUnitId, finished: value.dentalFinished?.length };
            }
          }
          if (fiber.child) stack.push(fiber.child);
          if (fiber.sibling) stack.push(fiber.sibling);
        }
        return {
          badge: (document.querySelector('.edit-badge')?.textContent ?? '').trim(),
          rows: document.querySelectorAll('.items-row').length,
          deck: document.querySelectorAll('.items-page').length,
          asksForFile: /Place the aligner file here/.test(document.body.innerText),
          session: session ?? null,
          status: document.querySelector('footer strong')?.innerText ?? '',
        };
      });
      /*
       * THE DETAIL IS THE OPERATOR'S FACTS ONLY. It used to print `d.props().units.length` too, and
       * on a PASS that read "rows 2, units 0" - because `readProps` walks to the viewport's scene
       * prop and the viewport is not mounted while the deck is up. A reader would have taken it for
       * an empty plate. A number that means "the reader was not there" must not sit beside numbers
       * that mean what they say; the footer is where the plate's count belongs.
       */
      check('q6 G4 Remove and Start on one unit in one tick leave the operator on the deck or in a step',
        (contested.rows > 0 || /· \d \/ \d/.test(contested.badge)) && !contested.asksForFile,
        `contested row ${JSON.stringify(contestedName)}, badge ${JSON.stringify(contested.badge)}, rows ${contested.rows}, deck pages ${contested.deck}, asked for a file ${contested.asksForFile}, session ${JSON.stringify(contested.session)}, status ${JSON.stringify(contested.status)}`);
      }
      if (PROBES.size > 0) note(`fault injection filtered to ${[...PROBES].join(', ')} - not the whole section`);
    }

    /*
     * r. DELIBERATE FAULT INJECTION, SECOND PASS: G1 (a write rejected after an earlier one
     * committed), G3 (a reply before its predecessor), G5 (a dependency times out while the far side
     * succeeded) and G7 (the background job stops).
     *
     * These four stood as `UNPROVEN` in §6 of the wiring review for one reason: the walk's only
     * worker lever DELAYED a reply, and none of these faults is a delay. `window.__faultHold` and
     * `window.__faultDownload` (see `faultLevers` at the top of this file) are the missing
     * conditions, and this section is what they were built for.
     *
     * The two acceptable outcomes are §6's, unchanged: the system recovers by itself to a state every
     * observer agrees on, or the problem is on the operator's screen in words they can act on. A
     * status line the next message replaces is not a screen - W-05 and W-07 were both that.
     *
     * HOLDING EVERY ANALYSIS REPLY IS SAFE ON THIS JOURNEY, which is why the lever needs no filter
     * beyond the worker's name: the only analysis jobs a drop and a purpose press start are the
     * batch's orients and the flow's. Placement goes through the same worker but is only reached by
     * generating supports (`useRegenerate`) or the denture orient, neither of which happens here.
     */
    if (runs('r')) {
      currentSection = 'r';
      const rCube = cubeStl();
      const rCup = cupStl();
      const rOpenCube = openCubeStl();
      const twoModels = [path.join(scratch, 'r-cube.stl'), path.join(scratch, 'r-cup.stl')];
      writeFileSync(twoModels[0], rCube);
      writeFileSync(twoModels[1], rCup);
      /**
       * Two models on the deck with their purpose chosen, and the detection about to run. The pair is
       * a parameter because G3 needs the two answers to DIFFER and the other probes do not care:
       * `[rAligner, rCube]` is a real aligner against a cube, which orient to visibly different
       * things, while a cube and a cup are seconds cheaper and enough for G5 and G7.
       *
       * `hold` is set AFTER the navigation on purpose: the lever script runs on every page load, so a
       * hold set before a `goto` is wiped by it - which cost one run to learn.
       */
      const twoRowDeck = async ({ hold = false, timerFloorMs = 0, files = [{ name: 'r-cube.stl', text: rCube }, { name: 'r-cup.stl', text: rCup }] } = {}) => {
        await page.goto(url);
        await page.waitForSelector('.start-screen', { timeout: 60000 });
        if (hold) await page.evaluate(() => { window.__faultHold = 'analysisWorker'; });
        // Both levers are armed HERE, after the navigation and before the purpose press that starts
        // the jobs. r5 first set the timer floor before calling this and lost it to the `goto` above -
        // the very trap written down two comments up, walked into an hour after writing it.
        if (timerFloorMs) await page.evaluate((ms) => window.__slowJobTimers(ms), timerFloorMs);
        await page.evaluate(({ dropped }) => {
          const transfer = new DataTransfer();
          for (const file of dropped) transfer.items.add(new File([file.text], file.name));
          document.querySelector('.start-screen').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
        }, { dropped: files });
        await answerCase(page);
        await page.waitForFunction((count) => document.querySelectorAll('.items-row').length === count, files.length, { timeout: 180000 });
      };
      /** What the rows say about themselves, in row order: the deck's only answer per model. */
      const detectLines = () => page.locator('[data-ui^="items-detect-"]').allInnerTexts();
      /** The background-work list, which is the screen that REMEMBERS a failure (W-05, W-07). */
      const activityRows = () => page.evaluate(() => [...document.querySelectorAll('.job-activity .job-row')]
        .map((row) => `${row.dataset.state}: ${(row.textContent ?? '').trim()}`));
      /**
       * Every row carries a VERDICT, which is the terminal-state claim three probes make.
       *
       * It used to ask only for non-empty text, and r2 passed on the strength of it: with the lever
       * holding every answer, the rows read "Checking the orientation…" and "Waiting its turn…" -
       * both non-empty, so "settled" was true and "the two rows say different things" was true, and
       * the probe proved nothing about either. A pending sentence is the system saying it does not
       * know yet, and it must never satisfy a check about what it decided.
       */
      const allSettled = (count = 2, ms = 240000) => rowsSettled(page, count, ms);

      /*
       * G1 - A WRITE REFUSED AFTER AN EARLIER ONE COMMITTED.
       *
       * "Each object with model" (the BENCH export row; the deck's key is "Export all STL") plans ONE FILE PER OBJECT (`planExport`), and `useExport` hands them
       * over in a loop: a Blob URL, an `<a download>`, `.click()`, one file at a time. The first
       * click has already put a file in the operator's downloads by the time the second runs, so this
       * is the journey's one true multi-step commit - and the step after the first commit can fail.
       *
       * THE INJECTION IS NOT HYPOTHETICAL. Chrome refuses multiple automatic downloads from a single
       * gesture unless the site is allowed them; `window.__faultDownload = 2` is that refusal, made
       * deterministic. What is being asked is not whether the browser can refuse - it is whether the
       * operator can tell afterwards WHICH of the two files they now have.
       *
       * No supports are generated: a model-and-supports plan includes the model part whether or not
       * the unit has supports, so two objects give two files either way, and the probe costs seconds.
       */
      if (probes('r1')) {
      await page.goto(url);
      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', twoModels);
      await page.waitForFunction(() => /2 objects/.test(document.querySelector('footer')?.innerText ?? ''), null, { timeout: 180000 });
      await d.quiet();
      await d.idle(500);
      const firstFile = page.waitForEvent('download', { timeout: 120000 }).then((download) => download.suggestedFilename(), () => '');
      await page.evaluate(() => { window.__faultDownload = 2; });
      await page.getByRole('button', { name: 'Each object with model' }).click();
      const landed = await firstFile;
      await d.idle(4000);
      const partial = await page.evaluate(() => ({
        attempted: window.__downloads ?? 0,
        status: document.querySelector('footer strong')?.innerText ?? '',
      }));
      const partialRows = await activityRows();
      await page.evaluate(() => { window.__faultDownload = 0; });
      /*
       * THE ASSERTION IS THE POSITIVE ONE (q6's lesson). Not "the status line does not lie" - a list
       * of the wrong screens I can imagine - but: can the operator find out that one file was written
       * and one was not? Naming the file that landed, or saying the export was partial, either
       * passes. A single generic failure sentence after a file has already been written does not: it
       * says nothing came out, and something did.
       */
      const saysPartial = (text) => {
        const said = String(text ?? '').toLowerCase();
        return (landed.length > 0 && said.includes(landed.toLowerCase())) || /partly|partial|1 of 2|one of the two|some of the files/.test(said);
      };
      check('r1 G1 a download refused after the first file landed tells the operator which files were written',
        partial.attempted >= 2 && landed.length > 0 && (saysPartial(partial.status) || partialRows.some(saysPartial)),
        `downloads attempted ${partial.attempted}, file that landed ${JSON.stringify(landed)}, status ${JSON.stringify(partial.status)}, activity ${JSON.stringify(partialRows)}`);
      }

      /*
       * G3 - A REPLY BEFORE ITS PREDECESSOR.
       *
       * Two replies are in flight at once in exactly one place on the deck journey, and finding that
       * out was most of this probe's work: the batch loop is strictly SERIAL by design
       * (`useBatchDetect`: a row's "Checking the orientation…" must be true when it says so) and
       * `meshClient` runs one job at a time, so neither has a pair to reorder. The pair is the batch's
       * orient of one row and the FLOW's orient of another, which the analysis pool runs side by side
       * under different keys (`batch-orient:<id>` and `dental-orient:<id>`).
       *
       * So: hold both settling replies, then release the NEWER one first. The flow's answer arrives
       * before the batch's, which was produced first - a reply before its predecessor, injected at
       * the channel instead of hoped for from a timing race.
       *
       * THE TWO MODELS MUST ORIENT TO DIFFERENT THINGS, which is what `openCubeStl` is for. A closed
       * cube answers "No rim found. Open it and use Edit rim." and the flow hands over to rim drawing; an
       * open one fails the mesh check, so the row reads "Could not check the orientation." and the
       * flow says so instead. With two identical answers a crossed reply would look exactly like a
       * correct one, and this probe would be unfalsifiable.
       *
       * THE PROBE COMPUTES ITS OWN EXPECTATION. A clean run of the same two files records both row
       * verdicts and where the flow lands on row 2; the faulted run must reproduce them. Nothing here
       * hard-codes what a cube orients to - and the check asserts that the two baseline verdicts
       * DIFFER, so the discrimination is proved in the same run that relies on it.
       *
       * THE FIRST VERSION OF THIS CHECK PASSED AND PROVED NOTHING, for the third time in two days in
       * this family. the settled reader asked only for non-empty row text, so with the lever holding every
       * answer the baseline read ["Checking the orientation…", "Waiting its turn…"] - and "the two
       * rows differ" was satisfied by two sentences that both mean "I do not know yet". The settled
       * reader now refuses a pending sentence, and the precondition is part of the claim rather than
       * a hope: `settledClean`, `bothHeld` and `baseline[0] !== baseline[1]` all have to hold.
       */
      if (probes('r2')) {
      const pair = [{ name: 'r-closed.stl', text: rCube }, { name: 'r-open.stl', text: rOpenCube }];
      await twoRowDeck({ files: pair });
      const settledClean = await allSettled();
      const baseline = await detectLines();
      await page.locator('.items-row').nth(1).click();
      await page.locator('[data-ui="items-start"]').click();
      await page.waitForFunction(() => /· \d \/ \d|could not|unusable/i.test(document.body.innerText), null, { timeout: 240000 }).catch(() => {});
      await d.idle(2000);
      const baselineScreen = await page.evaluate(() => ({
        badge: (document.querySelector('.edit-badge')?.textContent ?? '').trim(),
        alerts: [...document.querySelectorAll('[role="alert"]')].map((node) => (node.textContent ?? '').trim()).join(' | '),
        rotation: null,
      }));
      baselineScreen.rotation = (await d.props()).activeRotation ?? null;

      await twoRowDeck({ hold: true, files: pair });
      // The batch's orient of row 1 has been produced and held; the row still says it is checking.
      await page.waitForFunction(() => (window.__faultHeld?.() ?? 0) >= 1, null, { timeout: 240000 }).catch(() => {});
      const heldWhileWaiting = await detectLines();
      await page.locator('.items-row').nth(1).click();
      await page.locator('[data-ui="items-start"]').click();
      // And now the flow's orient of row 2, produced second.
      const bothHeld = await page.waitForFunction(() => (window.__faultHeld?.() ?? 0) >= 2, null, { timeout: 240000 }).then(() => true, () => false);
      // The newer reply first, then the older: the flow is answered before the batch that asked first.
      const releasedLate = await page.evaluate(() => ({ newest: window.__faultRelease('lifo', 1), rest: window.__faultRelease('fifo') }));
      await page.evaluate(() => { window.__faultHold = ''; });
      await page.waitForFunction(() => /· \d \/ \d|could not|unusable/i.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
      await d.idle(2500);
      const reordered = await page.evaluate(() => ({
        badge: (document.querySelector('.edit-badge')?.textContent ?? '').trim(),
        alerts: [...document.querySelectorAll('[role="alert"]')].map((node) => (node.textContent ?? '').trim()).join(' | '),
        rotation: null,
      }));
      reordered.rotation = (await d.props()).activeRotation ?? null;
      const injected = await page.evaluate(() => window.__faultSeen ?? 0);
      check('r2 G3 two orients in flight and the newer answered first: every observer still gets its own answer',
        settledClean && bothHeld && injected >= 2 && baseline.length === 2 && baseline[0] !== baseline[1]
          && reordered.badge === baselineScreen.badge && reordered.alerts === baselineScreen.alerts
          && JSON.stringify(reordered.rotation) === JSON.stringify(baselineScreen.rotation),
        `settled cleanly ${settledClean}, replies held ${injected}, released ${JSON.stringify(releasedLate)}, baseline verdicts ${JSON.stringify(baseline)}, rows while held ${JSON.stringify(heldWhileWaiting)}, flow after the reorder ${JSON.stringify(reordered)}, flow in the clean run ${JSON.stringify(baselineScreen)}`);
      }

      /*
       * G5 - THE FAR SIDE SUCCEEDED AND THIS SIDE GAVE UP.
       *
       * The app's real form of this is `ANALYSIS_TIMEOUT_MS`: ten minutes, after which the worker is
       * restarted and the job fails - while that worker may well have finished the work and posted
       * its answer. A walk cannot wait ten minutes, so the local half is injected as a CRASH on this
       * side (`window.__faultCrash`, which is what `WorkerTask.wire`'s `onerror` sees) with the far
       * side's answer still held. Same disagreement, same handler (`restart`), seconds instead of
       * minutes. The condition that was swapped is named rather than hidden: it is a crash, not a
       * timeout, so a TIMEOUT at this tier stays UNPROVEN and says so in the report.
       *
       * Then the held answer is released INTO a client that has already given up on it. Three things
       * must hold: the row reaches a terminal state with words, the answer that arrived too late does
       * not land as well (one effect per event, never two), and the rest of the batch still drains - a
       * dependency that failed must not take the queue with it.
       */
      if (probes('r3')) {
      const lateErrors = [];
      const onLateConsole = (message) => { if (message.type() === 'error') lateErrors.push(message.text()); };
      const onLatePageError = (error) => lateErrors.push(String(error));
      page.on('console', onLateConsole);
      page.on('pageerror', onLatePageError);
      await twoRowDeck({ hold: true });
      const firstHeld = await page.waitForFunction(() => (window.__faultHeld?.() ?? 0) >= 1, null, { timeout: 240000 }).then(() => true, () => false);
      const crashed = await page.evaluate(() => window.__faultCrash());
      await d.idle(2500);
      const afterCrash = await detectLines();
      // The answer the worker had already produced, handed to a client that has given up on it.
      const releasedAfterCrash = await page.evaluate(() => window.__faultRelease('fifo'));
      await page.evaluate(() => { window.__faultHold = ''; });
      await d.idle(2000);
      const settled = await allSettled();
      const lateRows = await detectLines();
      const lateActivity = await activityRows();
      /*
       * The list is mounted on the deck by a SECOND mount point (`App.tsx`), and `.job-activity` is
       * absolutely positioned against the viewport it normally lives in - so where it lands here is a
       * question a reading of the CSS cannot answer. The shot is the answer, and the box is checked
       * against the deck's own rows below.
       */
      await page.screenshot({ path: path.join(scratch, 'r3-deck-activity.png') });
      const panel = await page.evaluate(() => {
        const node = document.querySelector('.job-activity');
        const rows = document.querySelector('.items-list');
        const box = (element) => (element ? element.getBoundingClientRect() : null);
        const one = box(node);
        const list = box(rows);
        return !one || !list ? null : {
          panel: { x: Math.round(one.x), y: Math.round(one.y), w: Math.round(one.width), h: Math.round(one.height) },
          rows: { x: Math.round(list.x), y: Math.round(list.y), w: Math.round(list.width), h: Math.round(list.height) },
          onScreen: one.top >= 0 && one.left >= 0 && one.bottom <= window.innerHeight && one.right <= window.innerWidth,
          overlapsRows: one.left < list.right && one.right > list.left && one.top < list.bottom && one.bottom > list.top,
        };
      });
      page.off('console', onLateConsole);
      page.off('pageerror', onLatePageError);
      /*
       * BOTH ROWS, not just the one that failed: the second row is how the queue proves it survived
       * the first row's failure. `lateErrors` is read here rather than left to section `h`, which runs
       * at the end of the whole walk and would attribute a throw to whatever ran last.
       */
      check('r3 G5 a crash with the far side answer still in flight settles each row once, and the queue drains',
        firstHeld && crashed > 0 && settled && lateRows.length === 2 && lateRows.every((line) => line.trim().length > 0) && lateErrors.length === 0,
        `workers crashed ${crashed}, rows right after the crash ${JSON.stringify(afterCrash)}, late answers released ${releasedAfterCrash}, rows now ${JSON.stringify(lateRows)}, console errors ${JSON.stringify(lateErrors)}`);
      /*
       * THE SECOND CLAIM, AND IT IS A DIFFERENT ONE (q1/q2's rule). The first asks what the SYSTEM did
       * with a failure; this asks whether the operator can read it. Both halves were defects:
       * the background-work list was not mounted on the deck at all, so a crashed analysis worker left
       * its mark on one row's sentence and nowhere else; and once mounted it explained an orientation
       * check as a support build, because the activity list defaulted an unknown context to "build".
       * So the check reads the words as well as the box - a list in the right corner saying the wrong
       * thing is not a screen either.
       */
      check('r3b G5 and the failure is readable on the deck: in the background-work list, in its own words',
        lateActivity.length > 0 && lateActivity.every((row) => !/rebuild the supports|generate again/i.test(row))
          && Boolean(panel?.onScreen) && !panel?.overlapsRows,
        `activity ${JSON.stringify(lateActivity)}, panel ${JSON.stringify(panel)}`);
      }

      /*
       * G7 - THE BACKGROUND JOB STOPS, for longer than its period.
       *
       * `window.__faultHold` and no release: every orient the worker finishes is swallowed, so the
       * batch loop blocks on its first row for ever. A cube's detection takes a second or two, so
       * twenty seconds is already far past its period.
       *
       * WHAT THE DOCTRINE ASKS IS NOT "IS THERE A SPINNER". It is whether the good day and the bad day
       * look different, and whether the operator can act. So the claim has three parts: the pending
       * work still reads as pending, no row has been given a verdict it never received, and the deck
       * is still usable - the operator can start the row themselves instead of waiting on a detector
       * that has stopped.
       *
       * TWO THINGS I HAD WRONG UNTIL THE PROBE ANSWERED, and they are the reason the detail prints
       * more than the check asserts (S10: diagnose from a probe, not from a reading).
       *
       * 1. I expected NO Cancel, because `useBatchDetect` passes no AbortSignal. One is offered:
       *    `AnalysisClient.submit` passes a controller of its own, so `cancellable` is true. The
       *    operator is not trapped, and the detail counts them rather than assuming.
       * 2. The background-work row reads `Aligner oriented · 100%` and goes on reading it for as long
       *    as the job is stuck, with no elapsed time - a finished job and a job that will never
       *    finish draw the same row. `JobActivity.view` has the signal for this and wires it to
       *    `state === 'indeterminate'`, which is the one state that cannot happen here: a job that
       *    reported progress and then stopped is determinate. That control cannot fire for the
       *    failure it was written for, and it lives in vendored geocore, which this repo consumes as
       *    built - so it is handed over rather than patched: `docs/handoff-records.md#geocore-stuck-job-elapsed`.
       *    The check below does not fail on it; the release gate must not go red on a known gap in
       *    someone else's code, and the detail and the note are how it stays known.
       */
      if (probes('r4')) {
      await twoRowDeck({ hold: true });
      await page.waitForFunction(() => (window.__faultHeld?.() ?? 0) >= 1, null, { timeout: 240000 }).catch(() => {});
      await d.idle(20000);
      const stalled = await page.evaluate(() => ({
        held: window.__faultHeld?.() ?? 0,
        lines: [...document.querySelectorAll('[data-ui^="items-detect-"]')].map((node) => (node.textContent ?? '').trim()),
        startEnabled: !document.querySelector('[data-ui="items-start"]')?.disabled,
        removable: document.querySelectorAll('.items-row .remove:not([disabled])').length,
        activity: [...document.querySelectorAll('.job-activity .job-row')].map((row) => (row.textContent ?? '').trim()),
        cancels: document.querySelectorAll('.job-activity .job-row button').length,
      }));
      // Pending, never a verdict: the words a settled row uses must not be on screen for these.
      const verdicts = /upright|turned|no rim found|could not/i;
      const stillPending = stalled.lines.every((line) => line.length === 0 || !verdicts.test(line));
      await page.evaluate(() => { window.__faultHold = ''; });
      check('r4 G7 a detector that has stopped reads as pending, not as a verdict, and the deck still works',
        stalled.held >= 1 && stillPending && stalled.startEnabled && stalled.removable === 2,
        `answers swallowed ${stalled.held}, rows ${JSON.stringify(stalled.lines)}, Start enabled ${stalled.startEnabled}, rows removable ${stalled.removable}, background work ${JSON.stringify(stalled.activity)}, cancels offered ${stalled.cancels}`);
      if (stalled.activity.some((row) => /100%/.test(row))) note('r4 known gap: the stalled job still reads 100% with no elapsed time - docs/handoff-records.md#geocore-stuck-job-elapsed');
      }
      /*
       * G5, THE REAL ONE: A LOCAL TIMEOUT WHILE THE FAR SIDE SUCCEEDED.
       *
       * `r3` injected this disagreement as a crash, because `ANALYSIS_TIMEOUT_MS` is ten minutes and
       * a walk cannot wait that out - so the review recorded the TIMEOUT itself as `UNPROVEN` with
       * the missing condition named. `window.__longTimerFloorMs` is that condition: a timer of a
       * minute or more fires after a second and a half instead, and nothing else in this app waits
       * that long on a timer, so the lever reaches the job timeouts and nothing else.
       *
       * The worker's answer is held the whole time. So the far side finished, this side ran out of
       * patience, and then the answer arrives at a client that has already failed the job - which is
       * the disagreement G5 is about, now with the handler the ten-minute path would really use
       * (`WorkerTask.timeout` -> `restart`, not `onerror`).
       */
      if (probes('r5')) {
      const timeoutErrors = [];
      const onTimeoutConsole = (message) => { if (message.type() === 'error') timeoutErrors.push(message.text()); };
      page.on('console', onTimeoutConsole);
      page.on('pageerror', (error) => timeoutErrors.push(String(error)));
      await twoRowDeck({ hold: true, timerFloorMs: 1500 });
      const heldForTimeout = await page.waitForFunction(() => (window.__faultHeld?.() ?? 0) >= 1, null, { timeout: 240000 }).then(() => true, () => false);
      // The job's ten minutes, which are now a second and a half.
      await d.idle(5000);
      const afterTimeout = await detectLines();
      const timedOutActivity = await activityRows();
      // And now the answer the worker had produced all along, delivered to a job that has already failed.
      const releasedAfterTimeout = await page.evaluate(() => window.__faultRelease('fifo'));
      await page.evaluate(() => { window.__faultHold = ''; window.__restoreJobTimers(); });
      await d.idle(2500);
      const settledAfterTimeout = await allSettled();
      const timeoutRows = await detectLines();
      page.off('console', onTimeoutConsole);
      /*
       * THE SENTENCE IS PART OF THE CLAIM. A job that ran out of time must be explained as one - the
       * detection vocabulary's own timeout line - and not as a support build, which is what every
       * analysis job used to be told it was (W-13). The row that failed must also stay failed once
       * the late answer lands: one effect per event.
       */
      check('r5 G5 a job that ran out of time stays failed when its answer finally arrives, and says it timed out',
        heldForTimeout && settledAfterTimeout && timeoutRows.length === 2
          && timedOutActivity.some((row) => /took too long/i.test(row))
          && timedOutActivity.every((row) => !/rebuild the supports|generate again/i.test(row))
          && timeoutErrors.length === 0,
        `held ${heldForTimeout}, rows at the timeout ${JSON.stringify(afterTimeout)}, activity ${JSON.stringify(timedOutActivity)}, late answers released ${releasedAfterTimeout}, rows now ${JSON.stringify(timeoutRows)}, console errors ${JSON.stringify(timeoutErrors)}`);
      }

      /*
       * EXTERNAL INPUT IS NEVER ACTED ON UNVERIFIED - the one rule §8 carried as `UNVERIFIED`.
       *
       * A binary STL states its own triangle count in four bytes of its header, and that number is
       * untrusted input in the only sense that matters: it can be wrong, by accident or on purpose.
       * The dangerous reading is the credulous one - believe four million triangles, and the file
       * either consumes the plate's whole budget before a byte is parsed or is refused for a size it
       * does not have.
       *
       * `binaryStlTriangles` never returns more triangles than the file can hold: a header whose
       * records do not fit is ignored and the file's own size decides. So the claim under test is
       * NOT that such a file is refused - it is that the lie never reaches the budget.
       *
       * I WROTE THE RULE DOWN WRONG FIRST, and the probe is why I know. The handoff said a 200-byte
       * file claiming four million triangles is "refused as damaged"; it is not, it imports as the
       * two triangles it actually holds. Damaged is the OTHER case, r6b: a size that is not a whole
       * number of triangles, which cannot be anything but broken.
       */
      if (probes('r6')) {
      const liar = path.join(scratch, 'r-liar.stl');
      const header = Buffer.alloc(184);
      header.write('binary STL whose header lies about its triangle count', 0, 'latin1');
      header.writeUInt32LE(4000000, 80);
      writeFileSync(liar, header);
      await page.goto(url);
      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', [liar]);
      await d.idle(3000);
      const lied = await page.evaluate(() => ({
        status: document.querySelector('footer strong')?.innerText ?? '',
        footer: document.querySelector('footer')?.innerText ?? '',
      }));
      const claimed = /4[,.]?000[,.]?000/.test(lied.footer) || /4[,.]?000[,.]?000/.test(lied.status);
      const triangles = Number((/([\d,]+) triangles/.exec(lied.footer)?.[1] ?? '-1').replace(/,/g, ''));
      check('r6 a binary STL header claiming four million triangles never reaches the plate budget',
        !claimed && triangles >= 0 && triangles < 100 && !/the limit is|plate would hold|too large/i.test(lied.status),
        `triangles counted ${triangles}, four million mentioned ${claimed}, status ${JSON.stringify(lied.status)}`);
      }

      /*
       * AND THE CASE THAT IS GENUINELY DAMAGED (r6b). One byte more, so the bytes after the header
       * are not a whole number of 50-byte facets: the header cannot be believed and neither can the
       * size, which is the only shape `binaryStlTriangles` refuses outright. It must say DAMAGED -
       * the operator's next step is to export the file again - and must not reach for the budget
       * vocabulary, which would send them to delete objects off a healthy plate.
       */
      if (probes('r6b')) {
      const truncated = path.join(scratch, 'r-truncated.stl');
      const odd = Buffer.alloc(185);
      odd.write('binary STL truncated mid-facet', 0, 'latin1');
      odd.writeUInt32LE(4000000, 80);
      writeFileSync(truncated, odd);
      await page.goto(url);
      await enterEditor(page);
      await page.setInputFiles('.drop input[type=file]', [truncated]);
      await d.idle(3000);
      const broken = await page.evaluate(() => ({
        status: document.querySelector('footer strong')?.innerText ?? '',
        objects: /(\d+) objects?/.exec(document.querySelector('footer')?.innerText ?? '')?.[1] ?? '?',
      }));
      check('r6b a binary STL whose size is not whole triangles is refused as damaged, and nothing lands',
        broken.objects === '0' && /damaged/i.test(broken.status) && !/the limit is|plate would hold|too large/i.test(broken.status),
        `objects ${broken.objects}, status ${JSON.stringify(broken.status)}`);
      }

      if (PROBES.size > 0) note(`fault injection filtered to ${[...PROBES].join(', ')} - not the whole section`);
    }

    // u. Dental flow, Step 1 to Step 2 (the repo's reference aligner; synthetic files for the failure branches).
    if (runs('u')) {
      currentSection = 'u';
      const reference = PUBLIC_ALIGNER;
      const cube = path.join(scratch, 'cube.stl');
      const cup = path.join(scratch, 'cup.stl');
      const badStl = path.join(scratch, 'broken.stl');
      const notModel = path.join(scratch, 'notes.txt');
      const holed = path.join(scratch, 'holed.stl');
      writeFileSync(cube, cubeStl());
      /*
       * THE RIM GESTURES NEED A SHAPE WITH ROOM. `cube.stl` is 2 mm across, and no two handles may sit
       * inside `RIM_GRAB_REACH_MM` (0.84 mm) of each other - a press that near one grabs it instead of
       * adding another, which is the one-tool grammar working as designed. Three handles a grab reach
       * apart simply do not fit on 2 mm, so the drawing checks get a 12 mm cube: still no rim to
       * detect, and enough surface to express the gesture a person would actually make.
       */
      const roomyCube = path.join(scratch, 'roomy-cube.stl');
      writeFileSync(roomyCube, cubeStl(6));
      writeFileSync(cup, cupStl());
      writeFileSync(badStl, 'solid x\nthis is not a mesh\n');
      writeFileSync(notModel, 'not a model');
      const whole = readFileSync(reference);
      // Binary STL (84-byte head, 50 bytes a triangle): the last 40 triangles cut off leaves a hole.
      const count = whole.readUInt32LE(80);
      const cut = Buffer.from(whole.subarray(0, 84 + (count - 40) * 50));
      cut.writeUInt32LE(count - 40, 80);
      writeFileSync(holed, cut);
      const drop = (file) => page.setInputFiles('input[aria-label="Choose aligner file"]', file);
      const badge = () => page.locator('.edit-badge').textContent();
      const objects = async () => (await page.locator('footer').innerText()).match(/(\d+) objects?/)?.[1];
      const stepTo = async (text, ms = 20000) => page.waitForFunction((word) => (document.querySelector('.edit-badge')?.textContent ?? '').toLowerCase().includes(word.toLowerCase()), text, { timeout: ms });
      const noticeShown = (text, ms = 120000) => page.waitForFunction((word) => [...document.querySelectorAll('[role="alert"]')].some((node) => node.textContent.includes(word)), text, { timeout: ms });
      /** Every alert on screen, for a failure that needs to say what the app DID say. */
      const alertsNow = () => page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent.trim()).join(' | '));
      /** Back to Step 1 from wherever a scenario left off, so one bad scenario does not end the walk. */
      const backToStepOne = async () => {
        await page.goto(url);
        await enterEditor(page);
        await d.button('Aligner Support Production').click();
        await stepTo('Print angle · 2 / 4');
      };

      await page.goto(url);

      await enterEditor(page);
      await d.button('Aligner Support Production').click();
      /*
       * STRAIGHT TO STEP 1. The in-flow type card is gone (design doc §10, E1): detection takes the
       * profile as an argument, so the purpose arrives with the run from the Drop page. u0 therefore
       * asserts the ABSENCE of a card as well as the badge, because "no card" is the whole change and
       * a check that only read the badge would still pass with a card sitting under it.
       */
      await stepTo('Print angle · 2 / 4');
      const panelsShown = await page.locator('.panel.left, .panel.right').count();
      check('u0 Aligner Support Production enters at Step 1 with no type card and no generic side panels (U1)',
        panelsShown === 0 && await page.locator('.choice-key').count() === 0 && await page.getByText('Place the aligner file here').isVisible(),
        `panels ${panelsShown}, cards ${await page.locator('.choice-key').count()}`);
      await page.screenshot({ path: path.join(scratch, 'ux-a-step1-entry.png') });
      // The header Exit is gone from the dental screens (R7): a third way out that removed work was the trap.
      const headerExit = await page.locator('.nav-exit').count();
      await leaveToBench(page);
      await page.waitForFunction(() => !document.querySelector('.edit-badge'), null, { timeout: 5000 });
      check('u1 no header Exit on a dental screen; the x then Any model leaves Step 1 with the plate untouched',
        headerExit === 0 && (await objects()) === '0' && (await page.locator('.panel.left [inert]').count()) === 0, `header Exit ${headerExit}, objects ${await objects()}`);

      await d.button('Aligner Support Production').click();
      await stepTo('Print angle · 2 / 4');
      // Back IS offered at Step 1: it leaves for the Drop page rather than stepping backwards, which
      // is why removing the type step did not remove the button.
      check('u2 Step 1 asks for the aligner file and still offers a way out', await page.getByText('Place the aligner file here').isVisible() && await d.button('Back').isVisible());

      // The 3D view's chrome sits in grid columns, so two panels CANNOT overlap however their words wrap.
      // This measures the real boxes rather than trusting the rules: the title block on the left, the
      // controls on the right, the widgets at the foot and the status strip between them.
      const docked = async () => page.evaluate(() => {
        const box = (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return r.width && r.height ? [r.left, r.top, r.right, r.bottom] : null; };
        // `.edit-frame` is left out on purpose: it is the decorative border around the whole view, drawn
        // under everything, so it is meant to lie across all of them.
        const parts = { title: box('.edit-badge'), controls: box('.dental-side') ?? box('.edit-bar'), widgets: box('.debug-section'),
          status: box('footer.on-scene'), views: box('.viewport-view'), work: box('.job-activity'), note: box('.viewport-note'), toast: box('.undo-toast-region') };
        const hit = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        const names = Object.keys(parts), clashes = [];
        for (let i = 0; i < names.length; i += 1) for (let j = i + 1; j < names.length; j += 1) if (hit(parts[names[i]], parts[names[j]])) clashes.push(`${names[i]} over ${names[j]}`);
        const right = parts.controls, scene = document.querySelector('.viewport').getBoundingClientRect();
        return { clashes, controlsOnTheRight: !!right && right[0] > scene.left + scene.width / 2, shown: Object.entries(parts).filter(([, at]) => at).map(([name]) => name) };
      });
      {
        const seen = await docked();
        check('u2b the 3D view is docked: nothing overlaps anything, and the controls are on the right',
          seen.clashes.length === 0 && seen.controlsOnTheRight, `showing ${seen.shown.join(', ')}; ${seen.clashes.join(' | ') || 'no overlap'}`);
      }
      await page.screenshot({ path: path.join(scratch, 'ux-a-step1-drop.png') });

      /*
       * Out of Rim if the drop landed there. A mesh with no findable rim opens on Rim, which is an aligner's Step 1
       * since round 39: its way out is the step arrow, to the files (there is no Cancel back onto a print angle with
       * no rim any more). Callers reload into the flow after it. Fixtures that are not aligners hit this often.
       */
      const leaveRimIfOpen = async () => {
        if ((await page.locator('[data-ui="rim-why"]').count()) === 0) return;
        await page.locator('[data-ui="rim-back"]').click();
        await page.waitForSelector('.items-page', { timeout: 20000 });
      };

      await drop(notModel);
      await noticeShown('STL');
      check('u3 a file that is no model is refused in place, Step 1 stays', (await badge()).includes('Print angle · 2 / 4') && await page.getByText('Place the aligner file here').isVisible() && (await objects()) === '0', `status "${await d.status()}"`);
      await drop(badStl);
      await noticeShown('');
      await d.idle(1500);
      check('u4 a broken STL is refused in place, Step 1 stays, nothing is added', (await badge()).includes('Print angle · 2 / 4') && await page.getByText('Place the aligner file here').isVisible() && (await objects()) === '0', `status "${await d.status()}", objects ${await objects()}`);

      await drop(roomyCube);
      /*
       * NO RIM FOUND IS NO LONGER A DEAD END. Step 1 used to stop at "could not be oriented
       * automatically" and let Next refuse with "No aligner opening was found" - a notice with nowhere
       * to go. It now hands over to rim define mode, where the operator draws the rim themselves.
       *
       * The notice is gone ON PURPOSE: the mode replaces it, and a line saying detection failed sitting
       * over a dock that asks you to draw would be telling the operator off for arriving. So the dock
       * has to carry the reason instead, and that line is the thing this check is really about - an
       * unexplained drawing mode appearing by itself reads as a fault in the app.
       */
      await page.waitForFunction(() => /Rim · 1 \/ 4/.test(document.querySelector('.edit-badge')?.innerText ?? ''), null, { timeout: 60000 });
      const rimWhy = await page.locator('[data-ui="rim-why"]').innerText();
      check('u5 a shape with no detectable rim hands over to rim define mode, and the dock says why',
        (await badge()).includes('Rim · 1 / 4') && /could not find a rim/i.test(rimWhy),
        `badge "${(await badge()).slice(0, 30)}", why "${rimWhy.slice(0, 44)}"`);
      /*
       * DRAWING, FOR REAL. Three clicks on the model put three anchors down; then Adjust drags one of
       * them somewhere else. The count is what both checks read, and on the drag it is the ENTIRE
       * point: a browser fires a click when a drag releases, so a tool that did not tell the two apart
       * would quietly leave a fourth anchor behind every time the operator moved one.
       */
      await d.measureCanvas();
      /*
       * SPREAD WIDER THAN A HANDLE'S GRAB REACH, which these spots were not until the tools went away.
       * They sat 0.1 of the canvas apart - about 0.66 mm on this 2 mm cube - and `RIM_GRAB_REACH_MM`
       * is 0.84, so under the one-tool grammar every click after the first landed ON the previous
       * handle and picked it up instead of appending. That is the grammar working (two handles inside
       * a grab reach are one handle nobody can separate), and the fixture asking for something a
       * person could not do either.
       */
      const rimSpots = [[0.40, 0.42], [0.55, 0.42], [0.47, 0.57]];
      for (const spot of rimSpots) { await d.stroke(spot, spot, 1); await d.idle(300); }
      const rimPoints = async () => ((await page.locator('[data-ui="rim-point-count-control"]').innerText()) ?? '').trim();
      check('u5c a click on bare model puts one anchor down, while the loop is open', (await rimPoints()) === '3', `points ${await rimPoints()}`);
      /*
       * SNAP RIM, WIRED END TO END (docs/EDIT-WORKFLOW-PLAN.md 7a, round 12). This fixture is a cube (`roomy-cube`),
       * whose corners each join three creases, so no single loop runs through it: the armed click has to reach the
       * engine (`edge_loop_near`) and come back REFUSED with a reason on the status line - no edge within reach from
       * mid-face, or not a loop near a corner - and leave the three points as they were. Esc then puts Snap down without leaving Edit rim. The taking of a loop is proven where a loop exists:
       * the engine's sheet test, `src/dental/rim/snapLoop.test.ts`, and `scripts/perf/snapLoopProbe.ts` on real scans.
       */
      await page.locator('[data-ui="rim-snap"]').click();
      await d.idle(200);
      const armedBadge = (await badge()).replace(/\s+/g, ' ');
      await d.stroke([0.47, 0.50], [0.47, 0.50], 1);
      await d.idle(500);
      const snapSaid = await page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
      check('u5c2 an armed Snap rim says what a click will do, and a refused snap says why and keeps the drawing',
        /whole loop/i.test(armedBadge) && /No edge is near|does not close into one loop/.test(snapSaid) && (await rimPoints()) === '3',
        `badge "${armedBadge.slice(0, 60)}", status "${snapSaid.slice(0, 50)}", points ${await rimPoints()}`);
      await page.keyboard.press('Escape');
      await d.idle(200);
      const snapPressed = await page.locator('[data-ui="rim-snap"]').getAttribute('aria-pressed');
      check('u5c3 Esc puts an armed Snap rim down first, and Edit rim stays open', snapPressed === 'false' && (await badge()).includes('Rim · 1 / 4'),
        `pressed ${snapPressed}, badge "${(await badge()).slice(0, 30)}"`);
      /*
       * NO TOOL IS CHOSEN HERE ANY MORE, and that is the change: Place and Adjust are gone, and what a
       * press does is decided by what it landed on (`dental/rim/rimTarget.ts`). The presses below are
       * unchanged - a drag that starts on an anchor still moves it - because the grammar was built to
       * keep every gesture that already worked.
       */
      /*
       * A LONG DRAG, AND THE REASON IS A BUG THAT USED TO HELP. This dragged to [0.37, 0.38], about
       * 0.33 mm on a 2 mm cube - inside `closesLoop`'s reach of 0.67 mm - and u5e below still saw the
       * old spot as bare. It passed only because the VIEW ORBITED during the drag, which carried the
       * anchor further than the pointer did. With the orbit properly suppressed the anchor goes where
       * the pointer goes, so the drag has to be long enough to mean something on its own: this one is
       * about 1.6 mm, clear of both the close reach and `grabAnchor`'s 0.84 mm.
       */
      /*
       * THE LAST ANCHOR, NOT THE FIRST, and that is the one-tool grammar rather than a tuning choice.
       * While a loop is OPEN its first handle is the way to CLOSE it (`rimTargetAt` answers `close`
       * there, as `closesLoop` always has), so a press on it joins the loop instead of picking it up.
       * Dragging it was the old Adjust tool's privilege; now the target decides, and the first handle's
       * meaning while open is "finish". So the drag takes the last one, which has no second job.
       */
      await d.stroke(rimSpots[2], [0.62, 0.72], 10);
      await d.idle(500);
      check('u5d a drag moves an anchor and adds nothing: the click its release fires is not a new one', (await rimPoints()) === '3', `points ${await rimPoints()}`);

      /*
       * AND THE ANCHOR REALLY LEFT. The count alone cannot show that - an anchor that never moved would
       * also read 3 - so this asks the dock a question only a vacated spot can answer: a click where the
       * dragged anchor USED to be finds bare surface and adds a fourth. Four points, still open, means
       * it moved. (It is the last anchor's spot, for the reason above: the first one's would close the
       * loop rather than answer anything.)
       */
      await d.stroke(rimSpots[2], rimSpots[2], 1);
      await d.idle(400);
      const rimLoop = ((await page.locator('[data-ui="rim-loop-state-control"]').innerText()) ?? '').trim();
      check('u5e the dragged anchor really left its old spot, which is now bare surface',
        (await rimPoints()) === '4' && /open/i.test(rimLoop), `points ${await rimPoints()}, loop "${rimLoop}"`);

      /*
       * ESCAPE ABANDONS A DRAG AND NOTHING ELSE, which is `viewport/dragSession.ts`'s rule and takes
       * the capture phase to arrange: `App.tsx` answers Escape on a window listener registered at
       * mount, and in a dental step that means STEP BACK. A key that leaked would take the operator
       * out of rim define mode in the middle of a drag.
       *
       * WRAPPED, because a check may not take its section down with it (2026-11-19, u5p).
       */
      let said = 0;
      try {
        const spot = rimSpots[2];
        const before = await rimPoints();
        /*
         * A HALF DRAG ALONG u5d'S OWN PATH, which makes u5e the positive control for this check: the
         * same press and the same line, ending in Escape instead of a release. The path matters - a
         * drag that wandered off the model would leave a wrongly committed anchor close to where it
         * started, perhaps still within `RIM_GRAB_REACH_MM`, and the re-press below would pick that
         * one up and read four points while the anchor HAD moved (Fable, 2026-11-19).
         */
        await page.mouse.move(...d.at(...spot));
        await d.idle(200);
        await page.mouse.down();
        for (let i = 1; i <= 10; i += 1) {
          await page.mouse.move(...d.at(spot[0] + (0.62 - spot[0]) * i / 10, spot[1] + (0.72 - spot[1]) * i / 10));
        }
        await d.idle(200);
        await page.keyboard.press('Escape');
        await d.idle(400);
        await page.mouse.up();
        await d.idle(400);
        const stillDrawing = await page.locator('[data-ui="rim-point-count-control"]').count();
        said += 1;
        check('u5r Escape during an anchor drag is taken by the drag, so rim define mode is still on',
          stillDrawing === 1, `the rim dock is ${stillDrawing === 1 ? 'still there' : 'GONE: the key reached the app and stepped back'}`);
        /*
         * AND THE ANCHOR IS WHERE IT WAS. u5e's trick, inverted: a press on a spot an anchor still
         * occupies PICKS IT UP and adds nothing, while a press on a spot it has left appends. So the
         * count holding at four is the anchor never having moved.
         */
        await d.stroke(spot, spot, 1);
        await d.idle(400);
        said += 1;
        check('u5s an abandoned drag leaves the anchor where it started, with nothing committed',
          (await rimPoints()) === before, `points ${await rimPoints()} (was ${before} before the abandoned drag)`);
      } catch (error) {
        // ONLY WHAT THE TRY DID NOT REACH, so a failing run still accounts for exactly two checks.
        const why = error.message.split('\n')[0];
        if (said < 1) {
          check('u5r Escape during an anchor drag is taken by the drag, so rim define mode is still on',
            false, `the abandoned drag could not be driven: ${why}`);
        }
        if (said < 2) {
          check('u5s an abandoned drag leaves the anchor where it started, with nothing committed',
            false, `the anchor could not be read after the abandoned drag: ${why}`);
        }
      }

      /*
       * DELETE POINT, which needs a subject before it will do anything. Adjust picking an anchor up is
       * also what picks it OUT, so the press that would start a drag is the one that arms this - there is
       * no third tool in a mode whose whole job is one loop.
       *
       * ITS OWN SQUARE, WELL SPREAD, and that is the whole reason this clears first. `grabAnchor` takes
       * the nearest anchor within `RIM_GRAB_REACH_MM` (0.84 mm), and the cube is 2 mm across: the spots
       * the checks above use sit about 0.5 mm apart, so EVERY anchor is within reach of every other and
       * a press can never say which one it found. At this zoom 0.84 mm is about 182 canvas pixels, so
       * these four are laid out at least 250 apart - far enough that a press answers about ONE anchor.
       */
      await d.button('Clear').click();
      await d.idle(300);
      const squareSpots = [[0.40, 0.36], [0.60, 0.36], [0.60, 0.64], [0.40, 0.64]];
      for (const spot of squareSpots) { await d.stroke(spot, spot, 1); await d.idle(300); }
      await d.idle(200);
      const deleteKey = d.button('Delete point');
      check('u5e2 Delete point waits for a point to be picked, and is shown greyed rather than hidden',
        (await deleteKey.isVisible()) && !(await deleteKey.isEnabled()) && (await rimPoints()) === '4',
        `points ${await rimPoints()}`);

      await d.stroke(squareSpots[1], squareSpots[1], 1);
      await d.idle(300);
      check('u5e3 picking a point with Adjust turns Delete point on', await deleteKey.isEnabled());

      await deleteKey.click();
      await d.idle(400);
      check('u5e4 Delete point takes one point out and lets go of it',
        (await rimPoints()) === '3' && !(await deleteKey.isEnabled()), `points ${await rimPoints()}`);

      /*
       * AND THE PICKED ONE IS THE ONE THAT LEFT. A count of 3 reads the same whichever anchor went, so
       * this asks the dock a question only a vacated spot can answer: press where the deleted anchor used
       * to be and Delete point stays OFF, because nothing is in reach to pick up. The second press, on a
       * corner never touched, turns it back on - without which the first half would also pass if picking
       * had simply stopped working.
       *
       * THE FIRST PRESS NOW ALSO ADDS A POINT, and that is the one-tool grammar answering the same
       * question a second way: on an OPEN loop a tap on bare surface appends (`rimTargetAt`), and it
       * can only have appended because the spot WAS bare. Under the old tools this press happened in
       * Adjust, where a click placed nothing, so the count stayed at 3; it reads 4 now, and asserting 3
       * here would be asserting the tool that no longer exists.
       */
      await d.stroke(squareSpots[1], squareSpots[1], 1);
      await d.idle(300);
      const goneSpotOff = !(await deleteKey.isEnabled());
      const afterGoneSpot = await rimPoints();
      await d.stroke(squareSpots[3], squareSpots[3], 1);
      await d.idle(300);
      check('u5e5 the deleted point really left its own spot, and the others stayed',
        goneSpotOff && afterGoneSpot === '4' && (await deleteKey.isEnabled()) && (await rimPoints()) === '4',
        `old spot picks ${goneSpotOff ? 'nothing' : 'something'} and reads ${afterGoneSpot} points, then ${await rimPoints()}`);

      /*
       * THERE IS NO TOOL TO GO BACK TO, and this idle is all that is left of the step that did it.
       * It used to press Place: a click in Adjust moved points rather than making them, so the
       * triangle below was never drawn and Close loop waited out its timeout - the toll the two tools
       * charged on every check that drew after one that adjusted. The wait stays, to let React draw
       * the press above before Clear below reads the drawing.
       */
      await d.idle(200);

      /*
       * AND THE WHOLE WAY THROUGH, on THIS first entry, while the cube is alone on the plate and the
       * fit has it centred. Close the loop, press Done, and the drawing becomes the aligner's rim
       * through `dental_rim_from_points` (engine 61). Until that landed Done refused every sound loop,
       * so this is the check that could not be written before.
       */
      /*
       * CLEAR FIRST, and draw a clean triangle. The loop left by the checks above is deliberately a
       * mess - an anchor dragged outside and a fresh one dropped where it used to be - so it crosses
       * itself, and Done refuses it CORRECTLY. Pressing Done there would have tested the refusal, not
       * the rim. Clear is exercised on the way through.
       */
      /*
       * THE CONTROL for u5j below, taken here because there is no rim on the model yet - a draft is
       * drawn in its own colour by `RimDraftLayer`, and `areaPolicy` does not exist until Done. A bare
       * count at Step 2 would prove nothing: GL, lighting and the legend all put stray pixels on screen.
       */
      const rimInk = await sceneToken(page, '--mark-area-edge');
      const noRimYet = await canvasColour(page, rimInk, { without: ['.scene-legend'] });

      await d.button('Clear').click();
      await d.idle(300);
      check('u5f0 Clear takes the whole drawing away', (await rimPoints()) === '0', `points ${await rimPoints()}`);
      for (const spot of [[0.42, 0.42], [0.54, 0.44], [0.47, 0.55]]) { await d.stroke(spot, spot, 1); await d.idle(300); }

      await d.button('Close loop').click();
      await d.idle(300);
      const closedLoop = ((await page.locator('[data-ui="rim-loop-state-control"]').innerText()) ?? '').trim();
      check('u5f Close loop joins the last point back to the first', /closed/i.test(closedLoop), `loop "${closedLoop}"`);

      // Rim is the aligner's Step 1 (round 39): its one forward key is Next, which uses a sound drawing.
      const doneKey = d.button('Next');
      check('u5g a sound loop lets Next through, with nothing left in the way', await doneKey.isEnabled());
      await doneKey.click();
      await page.waitForFunction(() => /Print angle . 2 \/ 4/.test(document.querySelector('.edit-badge')?.innerText ?? ''), null, { timeout: 60000 });
      check('u5h Next turns the drawing into the rim and goes on to the print angle',
        (await badge()).includes('Print angle · 2 / 4') && /rim saved/i.test(await d.status()), `status "${await d.status()}"`);

      /*
       * AND THE OPERATOR CAN GO ON. This is the check the feature exists for: a hand-drawn rim has to
       * reach Step 2, or the mode has only moved the dead end one screen later. The walk pressed Back
       * here before and never found out.
       */
      await d.button('Next').click();
      await stepTo('Support area · 3 / 4', 120000);
      check('u5i Next carries a hand-drawn rim through to Step 2',
        (await badge()).includes('Support area · 3 / 4'), `badge "${(await badge()).slice(0, 34)}", status "${await d.status()}"`);

      /*
       * AND THE OPERATOR CAN SEE WHAT THEY DREW. `DentalRimOutline` used to return null for anything
       * but a `lower-edge-loop`, so a drawn rim - always a `projection-fallback`, because a drawn loop
       * claims no detection it did not earn - left no mark once the mode closed. The drawing was saved
       * and invisible. This measures the rim colour ON THE MODEL against the control above, with the
       * legend's own swatch of that colour masked out, so it answers the operator's question rather
       * than the renderer's.
       */
      const rimDrawn = await canvasColour(page, rimInk, { without: ['.scene-legend'] });
      await page.screenshot({ path: path.join(scratch, 'ux-a-step2-drawn-rim.png') });
      check('u5j the drawn rim is visible on the model in Step 2, in the colour the legend names',
        rimDrawn.count > noRimYet.count + 60,
        `${rimDrawn.count} px of ${rimInk} with the rim vs ${noRimYet.count} without, box ${JSON.stringify(rimDrawn.box)}`);
      /*
       * u5p AND u5q: AN AREA MADE BY HAND GOES ON TO STEP 3, AND STEP 3 HAS A PANEL FOR IT.
       *
       * Every other dental check in this file walks a DETECTED area, which is a `two-contour` policy.
       * An area the operator made is `legacy` (`src/dental/manualArea.ts`) - whether painted from
       * scratch or, as here, derived from a rim they drew - and three separate places tested for
       * `two-contour` when what they meant was "has been through the flow". The card's Open door sent
       * such a card through STEP 1, which re-orients and deletes the supports it was opened to show;
       * and `reviewStructure` in `App.tsx` then returned nothing, so Step 3 drew its badge, "Review
       * the supports... then press OK", above no tools, no settings and no OK key. A step with
       * nothing to do and no way on but Back.
       *
       * WHY NOTHING CAUGHT IT, which is the part worth keeping. No walk had ever carried a hand-made
       * area past Step 2: u5 draws a rim and goes straight back, u8 and u8b stop at the empty Step 2,
       * and the whole x section uses the reference aligner, which HAS a detected area. The unit tests
       * could not have caught it either - the defect was in the host's own expression of a rule that
       * had no pure form until `reviewStructureOf` was lifted out.
       *
       * AND WHY HERE rather than in u8's branch, where it was first written: this machine's fixture
       * hands Step 1 over to rim define mode, so that branch never executes and two checks sat in it
       * doing nothing. The drawn rim reaches the same `legacy` policy by the route the gate takes.
       *
       * THE HUNT, THIRD COPY, DEBT NOT TAKEN: `paintZoneOnModel` and u10's `paintStroke` do the same
       * "stroke a grid until the unit's own count moves" dance. They are not merged because the
       * common part is a six-line loop while the differences are the brush to arm, the counter to
       * watch and the view to work from - a helper taking all three hands back about as much as it is
       * given, which is the hub this repo's own rule says not to extract.
       */
      /*
       * FROM BOTTOM VIEW, AND THAT IS NOT A DETAIL - it is the difference between a hunt that lands
       * on its first stroke and one that orbits a 374k-triangle mesh through software GL fifty times
       * looking for the model. `paintZoneOnModel` sets the view for exactly this reason, and the app
       * itself tells the operator supports attach underneath. A miss DRAGS THE VIEW instead of
       * painting, so every miss also moves the target: a big grid is not a better search, it is a
       * slower one with worse aim.
       */
      /*
       * ALL OF IT INSIDE ONE TRY, because a check may not take its section down with it. It did,
       * twice: once waiting for a button by a name this unit never shows, and once on `d.quiet()`,
       * whose condition is `!!document.querySelector('.job-activity')?.hidden` - FALSE FOREVER when
       * that element is absent, which it is on this screen. Five minutes, a throw, and section u
       * lost every check after this point: 83 ran where 197 were expected.
       */
      try {
      await page.getByRole('button', { name: 'Bottom view', exact: true }).click();
      await d.idle(1500);
      const brush = page.locator('.dental-brush');
      await brush.getByRole('button', { name: 'Paint', exact: true }).click();
      await d.measureCanvas();
      const stamps = async () => (await d.props()).activeDental?.stamps ?? 0;
      let landed = 0;
      hunt: for (const fy of [0.46, 0.52, 0.40, 0.58, 0.34]) {
        for (const fx of [0.48, 0.40, 0.56, 0.34, 0.62]) {
          await d.stroke([fx - 0.04, fy], [fx + 0.04, fy], 12);
          await d.idle(250);
          if ((await stamps()) > 0) {
            // It lands here: paint around it, so the area carries enough faces to place tips on.
            for (const dy of [-0.04, 0, 0.04]) { await d.stroke([fx - 0.09, fy + dy], [fx + 0.09, fy + dy], 18); await d.idle(200); }
            landed = await stamps();
            break hunt;
          }
          // A miss turned the view rather than painting: put it back, or the next guess aims at nothing.
          await page.getByRole('button', { name: 'Bottom view', exact: true }).click();
          await d.idle(500);
        }
      }
      await d.idle(1500);
      const tipsReady = landed > 0 && await page
        .waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 240000 })
        .then(() => true, () => false);
      if (!tipsReady) {
        /*
         * SKIPPED AND COUNTED. A paint stroke has to find the model from whatever view Step 2 opened
         * on, and on a model this walk has never painted that is a search, not a certainty. Saying so
         * and tallying it is the difference between "this machine could not reach the screen" and a
         * silent two-check hole - which is the exact fault being repaired two branches below.
         */
        skippedByDesign += 2;
        note(`u5p / u5q skipped: no paint stroke reached this model from Step 2's own view (${landed} stamps), so there was no hand-made area to carry into Step 3`);
      } else {
        /*
         * WRAPPED, because a check may not take its section down with it. The first version of this
         * block waited for a button by NAME and threw when it never came, and the throw cost section
         * u every check after this point - a bigger failure than the one being tested for.
         */
        try {
          await d.button('Next').click();
          await stepTo('Supports · 4 / 4', 240000);
          /*
           * WAIT FOR THE PANEL, NOT FOR A NAMED KEY. Step 3's way on is `Export STL` where there is
           * a bench to hand back to and the step's own OK where there is not (`reviewWayOn`), and
           * this unit arrives through Exit, so the name is not knowable here. The
           * Adjust panel is what the defect actually removed: the badge rendered, and underneath it
           * there were no tools, no settings and no way on at all.
           */
          const adjust = page.locator('[data-ui="aligner-adjust-title"]');
          await adjust.waitFor({ state: 'visible', timeout: 180000 });
          // NOT `d.quiet()`: the same trap as above. Its condition is false forever where
          // `.job-activity` is absent, and it burns the five-minute default before throwing.
          await d.idle(1500);
          const policy = (await d.props()).activeDental;
          /*
           * `.edit-row.step-nav` is where this step keeps "the way back and the way on, as one
           * block" (`DentalSupports.tsx`), so the defect - a badge with no way on - is exactly this
           * row holding nothing but Back. Naming the BUTTON was what went wrong twice before: its
           * label is `Export STL` where there is a bench to hand back to and the step's own OK where
           * there is not, and this unit arrives through Exit.
           */
          const keys = await page.locator('.step-nav button').count();
          await page.screenshot({ path: path.join(scratch, 'ux-a-step3-hand-made-area.png') });
          check('u5p an area made by hand reaches Step 3 with a real panel, not a badge over an empty step',
            policy?.kind === 'legacy' && (await adjust.count()) === 1 && keys > 1,
            `policy ${JSON.stringify(policy)}, Adjust ${await adjust.count()}, keys in the step nav ${keys} (Back plus a way on)`);
          await adjust.click();
          await d.idle(400);
          const treeInput = page.locator('[data-ui="aligner-tree-branches"] input');
          const braceInput = page.locator('[data-ui="aligner-cross-braces"] input');
          const reason = page.locator('[data-ui="aligner-structure-fixed"]');
          /*
           * THE PAIR IS THE BEHAVIOUR. A `legacy` policy has nowhere to store a structure, so
           * `onDentalStructureChange` returns without dispatching and a live switch would be a dead
           * control - but greyed out with no reason is its own defect, so the sentence is checked
           * beside the `disabled`. Same bargain Step 2 strikes for the strip sliders on a painted
           * area (`dental-area-fixed`), and the switches still read out what the build will really
           * use, which `makeDentalPolicy` resolves to `defaultDentalStructure`.
           */
          check('u5q Step 3 shows Tree and Brace as a disabled readout, with the reason, on an area made by hand',
            await treeInput.isDisabled() && await braceInput.isDisabled() && await reason.isVisible(),
            `tree disabled ${await treeInput.isDisabled()}, brace disabled ${await braceInput.isDisabled()}, reason "${(await reason.count()) ? (await reason.innerText()).slice(0, 60) : 'absent'}"`);
        } catch (error) {
          check('u5p an area made by hand reaches Step 3 with a real panel, not a badge over an empty step',
            false, `Step 3 was not reached from a hand-made area: ${error.message.split('\n')[0]}`);
          skippedByDesign += 1;
          note('u5q skipped: Step 3 was never reached, so there were no switches to read');
        }
        // However that ended, get back to a step whose Back reaches Step 1, so the rest of u runs.
        for (let i = 0; i < 2; i += 1) {
          if (/Support area . 3 \/ 4/.test(await page.locator('.edit-badge').innerText().catch(() => ''))) break;
          await d.button('Back').click().catch(() => {});
          await d.idle(1200);
        }
      }
      } catch (error) {
        check('u5p an area made by hand reaches Step 3 with a real panel, not a badge over an empty step',
          false, `the hand-made area never reached Step 3: ${error.message.split('|')[0].slice(0, 90)}`);
        skippedByDesign += 1;
        note('u5q skipped: Step 3 was never reached, so there were no switches to read');
      }
      await d.button('Back').click();
      await stepTo('Print angle · 2 / 4');

      /*
       * AND THE DOOR OPENS BOTH WAYS. Rim define mode used to be one-way: once it was left there was
       * no event that could reopen it, so Cancel stranded the operator, an abandoned drawing could
       * not be reached, and a rim whose side the engine could not settle could never be redrawn.
       *
       * The last check here is the one that matters most. Reopening and then cancelling used to clear
       * `dentalRimOwn`, which was `next()`'s only test for a hand-drawn rim - so this exact sequence
       * would have thrown away a rim that was already saved and sound. `next()` asks the unit policy
       * now, and this is what holds it to that.
       */
      const drawAgain = d.button('Edit rim');
      check('u5k Step 1 offers the way back into the drawing for a hand-drawn aligner',
        (await drawAgain.isVisible()) && (await drawAgain.isEnabled()));
      await drawAgain.click();
      await page.waitForFunction(() => /Rim · 1 \/ 4/.test(document.querySelector('.edit-badge')?.innerText ?? ''), null, { timeout: 20000 });
      /*
       * AND THE DRAWING IS THERE, which this asked nothing about until 2026-11-10. It checked the
       * BADGE and stopped, so it stayed green while the canvas came back EMPTY: Done clears the draft
       * into the policy, and re-entry seeded only from a detection proposal, which a hand-drawn
       * aligner has not got. Reopening to edit a confirmed rim meant drawing it again from nothing.
       */
      const reopened = await rimPoints();
      check('u5k2 Edit rim reopens the mode, with the rim that was confirmed in it as points',
        (await badge()).includes('Rim · 1 / 4') && Number(reopened) > 0,
        `badge "${(await badge()).slice(0, 34)}", points ${reopened}`);
      // Next with nothing changed keeps the rim in force (round 39: Rim is Step 1, and Next is its one way on).
      await d.button('Next').click();
      await stepTo('Print angle · 2 / 4');
      await d.button('Next').click();
      await stepTo('Support area · 3 / 4', 120000);
      check('u5k3 a rim already saved survives a reopen and a Next, and still reaches Step 2',
        (await badge()).includes('Support area · 3 / 4'), `badge "${(await badge()).slice(0, 34)}", status "${await d.status()}"`);
      await d.button('Back').click();
      await stepTo('Print angle · 2 / 4');

      /*
       * BACK ON THE PRINT ANGLE OPENS RIM, its Step 1 (round 39, owner: "Yes, do it"), and Rim's own Back goes on to the
       * files - so the two are a way back, never a loop. The rim here is the operator's own, reopened as an unchanged
       * seed: nothing of theirs would be lost, so no question is asked on the way out.
       */
      await d.button('Back').click();
      const rimFromBack = await page.waitForFunction(() => /Rim · 1 \/ 4/.test(document.querySelector('.edit-badge')?.innerText ?? ''), null, { timeout: 20000 })
        .then(() => true, () => false);
      check('u5l0 Back on the print angle opens Rim, Step 1, with the step arrow and Next, not Cancel',
        rimFromBack && await page.locator('[data-ui="rim-back"]').isVisible() && await d.button('Next').isVisible() && (await d.button('Cancel').count()) === 0,
        `badge "${(await badge()).slice(0, 30)}"`);
      await page.locator('[data-ui="rim-back"]').click();
      /*
       * BACK AT STEP 1 STEPS OUT TO THE CASE (E1b), not out of the session. The Items page comes up
       * over a LIVE flow, which is a shape the app could not be in before: every earlier route to a
       * start screen sent `exit` first. The rows ARE the case, so the object just worked on is still
       * listed - had Back exited, the finished marks would have gone with it.
       *
       * Checking for the absence of `.start-task` matters as much as the presence of the rows: the old
       * behaviour landed on the Drop page, and a check that only looked for "some start screen" would
       * have passed either way.
       */
      await page.waitForSelector('.items-page', { timeout: 20000 });
      check('u5l Back at Step 1 shows the case instead of ending it: the rows, not the Drop page',
        (await page.locator('.items-list li').count()) > 0 && (await page.locator('.start-task').count()) === 0,
        `rows ${await page.locator('.items-list li').count()}, drop pages ${await page.locator('.start-task').count()}`);


      /*
       * AND THE BENCH HAS A WAY BACK TOO, which until 2026-11-17 it did not.
       *
       * u5l proves the route Step 1's Back opens. Exit opens no route at all: it hands the operator the
       * bench, with the models still on the plate and not one control naming the case they belong to.
       * A single dropped aligner - the ordinary run, the fast path m1b describes - therefore reached
       * the deck only by going back UP the flow, and an operator who pressed Exit first could not reach
       * it again at all. The owner reported exactly that, as the deck having disappeared.
       *
       * The check walks the real way out and in: open the row, Exit to the bench, and ask the bench for
       * the case. The absence of the key on an EMPTY plate is asserted by u1 one screen earlier, where
       * Exit at Step 1 leaves nothing behind - a key offering a case that does not exist is the other
       * half of this being right.
       */
      await page.locator('[data-ui="items-start"]').click();
      /*
       * WAIT FOR THE SETTLED STATE, NOT STEP 1. This row has a HAND-DRAWN rim and no detectable one,
       * so re-opening it runs orientation, finds no rim again, and hands over to rim define mode -
       * passing through Step 1 on the way. Waiting for the Step 1 badge waits for a state the app
       * steps OVER, which is the long-standing trap recorded in this project's CLAUDE.md: it caught
       * the transient on one run and missed it on the next, and a 60 s cap only made the miss slower.
       * Any badge means the flow is open, which is all this needs before pressing the way out.
       */
      await page.waitForFunction(() => !!document.querySelector('.edit-badge'), null, { timeout: 60000 });
      await d.idle(400);
      /*
       * THE CARD'S CLOSE IS THE WAY TO THE FILES INSIDE A STEP (owner, 2026-11-21). The header's
       * "Your files" key is hidden while a dental step is open, so this button is the only door left
       * there: if its handler stopped opening the deck, the step would have no way to the case but Exit,
       * which is the dead end u5m exists for. Rim define mode is the step this row settles in, which is
       * also the detour - the case the card is least likely to have been tried in by hand.
       */
      const headerKeyInStep = await page.locator('[data-ui="nav-files"]').isVisible().catch(() => false);
      await page.locator('[data-ui="step-close"]').click();
      await page.waitForSelector('.items-page', { timeout: 20000 });
      check('u5t the step card close opens the files with the case still listed, and the header key is not doubled',
        !headerKeyInStep && (await page.locator('.items-list li').count()) > 0 && (await page.locator('.start-task').count()) === 0,
        `header key in step ${headerKeyInStep}, rows ${await page.locator('.items-list li').count()}, drop pages ${await page.locator('.start-task').count()}`);
      await page.locator('[data-ui="items-start"]').click();
      await page.waitForFunction(() => !!document.querySelector('.edit-badge'), null, { timeout: 60000 });
      await d.idle(400);
      await leaveToBench(page);
      await page.waitForFunction(() => !document.querySelector('.edit-badge'), null, { timeout: 10000 });
      const benchKey = page.locator('[data-ui="nav-files"]');
      const onBench = await benchKey.isVisible().catch(() => false);
      if (onBench) {
        await benchKey.click();
        await page.waitForSelector('.items-page', { timeout: 20000 });
      }
      check('u5m the bench offers the way back to the case, so it is not a dead end',
        onBench && (await page.locator('.items-page').count()) === 1 && (await page.locator('.items-list li').count()) > 0,
        `key on bench ${onBench}, decks ${await page.locator('.items-page').count()}, rows ${await page.locator('.items-list li').count()}`);
      /*
       * ESC ON THE DECK MUST NOT REACH THE FLOW UNDERNEATH, and until 2026-11-17 it did.
       *
       * The app's key handler was not gated on the start screen, so Escape here ran `dental.exit` -
       * which removes the worked-on unit's supports, hand edits and dental policy - while the deck
       * stayed on screen and said nothing. The only trace was the exit status line, which is what
       * this asserts the ABSENCE of.
       *
       * WHERE IT LANDS IS A SEPARATE FACT, and it changed on 2026-11-18. The deck has always
       * answered Escape with its own Back - out to the Drop page - but nothing focused the page on
       * arrival, so that handler never fired either. Focusing it made the deck's own key work, so
       * Escape now leaves the deck. That is the deck's documented behaviour, not a regression: what
       * matters here is that the SESSION is untouched and the operator is not thrown into the flow.
       */
      await page.keyboard.press('Escape');
      await d.idle(500);
      const lineAfterEsc = (await page.locator('footer').innerText()).replace(/\s+/g, ' ');
      const onStartScreen = (await page.locator('.start-screen, .items-page').count()) > 0;
      check('u5l2 Esc on the deck leaves by the deck own key, and never reaches the flow underneath',
        onStartScreen && !/without supports/i.test(lineAfterEsc),
        `start screens ${onStartScreen}, status "${lineAfterEsc.slice(0, 80)}"`);

      // A CLEAN PLATE for the next fixture, and a reload is deterministic where re-entering a row is
      // not: the rows carry two cubes from above, and everything below assumes one object.
      await backToStepOne();

      /*
       * Cancel gets its OWN entry and needs no anchors, which is why it goes second: a second cube is
       * laid out BESIDE the first, so the fixed canvas fractions above would miss it. Drawing has to
       * happen while the plate holds one object.
       */
      await drop(cube);
      await page.waitForFunction(() => /Rim · 1 \/ 4/.test(document.querySelector('.edit-badge')?.innerText ?? ''), null, { timeout: 60000 });
      /*
       * RIM IS STEP 1 HERE, NOT A MODE (round 39). Its way back used to be Cancel, onto a print angle with no rim
       * whose Next could only say "press Edit rim" - and once Back on the print angle opened Rim, Cancel and Back
       * were a loop with no way out to the files. Now: the step arrow (to the files), and Next, off until a rim is
       * drawn, saying so.
       */
      const rimStepKeys = { cancel: await d.button('Cancel').count(), back: await page.locator('[data-ui="rim-back"]').isVisible() };
      check('u5b Rim with no rim found is Step 1: the step arrow back, no Cancel, still in the flow',
        rimStepKeys.cancel === 0 && rimStepKeys.back && (await badge()).includes('Rim · 1 / 4'), `${JSON.stringify(rimStepKeys)}, badge "${(await badge()).slice(0, 30)}"`);

      // AND IT SAYS WHAT TO DO: Next is off, and its tooltip is the reason - draw the rim - not a dead key.
      const rimNext = d.button('Next');
      const rimNextWhy = await rimNext.getAttribute('title').catch(() => '');
      check('u5b2 Next on Rim with nothing drawn is off and says to draw the rim', await rimNext.isDisabled() && /Place at least three points/.test(rimNextWhy ?? ''), `title "${rimNextWhy}"`);
      await page.locator('[data-ui="rim-back"]').click();
      const leftForFiles = await page.waitForSelector('.items-page', { timeout: 20000 }).then(() => true, () => false);
      // No badge() in the detail: on the files page there is no badge, and reading one waits 30 s for nothing.
      check('u5b3 Back on Rim, Step 1, with nothing drawn goes straight to the files', leftForFiles, `step badges on screen ${await page.locator('.edit-badge').count()}`);

      /*
       * A CLEAN PLATE before the next fixture. Two cubes were dropped above - one kept its drawn rim,
       * one was cancelled - and everything below assumes a plate holding a single object, because a
       * second is laid out beside the first and every canvas fraction here is fixed.
       */
      await backToStepOne();

      await drop(holed);
      await noticeShown('holes or non-manifold');
      /*
       * The holes warning survives the handover. This mesh has no findable rim either, so it ends in rim
       * define mode - and what orientation DID find about it still applies to the shape being drawn on,
       * so the mode carries the notice in rather than dropping it on the way.
       */
      check('u6 a mesh with holes is warned about before detection is trusted', await page.getByText('holes or non-manifold').isVisible());
      await leaveRimIfOpen();
      // Back lands on the case's rows now (u5l); the next fixture wants a clean plate, so reload in.
      await backToStepOne();
      await drop(cup);
      // The cup is a closed, manifold thick cup: a cavity opening but no CENTRAL opening, so the type that
      // insists on one should offer a switch. Its own scenario, and a failure here used to end the walk
      // before everything below - which is most of the dental flow.
      // Set once u7 has had its say, so a throw further down cannot re-report a check that already PASSED.
      let u7Reported = false;
      try {
        /*
         * TWO honest endings, not one. The engine either ORIENTS the cup and says the opening contradicts
         * the chosen type (the mismatch notice, which Keep dismisses), or it cannot find a rim at all -
         * and THAT ending is no longer a notice. It hands over to rim define mode, where the operator
         * draws the rim themselves. The `orient-ways-failed` row is gone from this path with it.
         *
         * What the check is really about survives both endings, which is why it is written this way:
         * Step 1 OFFERS A WAY OUT rather than continuing as if nothing were wrong. On the mismatch
         * ending the way out is naming the aligner type; on the rim ending it is the mode itself.
         */
        // Inherits `forSlowMachines` (120 s on CI): one of these two endings always arrives, so a
        // cap below the CI default can only ever be a false red on a slow runner.
        await page.waitForSelector('[data-ui="orient-ways-mismatch"], [data-ui="rim-why"]');
        const ways = (await page.locator('[data-ui="rim-why"]').count()) > 0 ? 'rim' : 'mismatch';
        // One profile is embedded and it insists on an opening, so the row explains itself instead of switching.
        const offered = ways === 'rim' ? 1
          : await page.locator('[data-ui="orient-ways-mismatch"] [data-ui="orient-only-type"], [data-ui="orient-ways-mismatch"] [data-ui^="orient-switch-"]').count();
        check('u7 a model with no central opening is offered a way out instead of silently continuing', offered > 0,
          ways === 'rim' ? 'handed over to rim define mode' : 'mismatch notice, ' + offered + ' way(s) out');
        u7Reported = true;
        if (ways === 'mismatch') {
          await page.getByRole('button', { name: /^Keep / }).click();
          check('u7b Keep dismisses the type prompt', (await page.getByText('different aligner type').count()) === 0);
        } else {
          // Rim define mode is not an opinion to disagree with, so it carries no Keep: the way on is to draw.
          check('u7b Keep dismisses the type prompt', (await page.locator('[data-ui="orient-keep-type"]').count()) === 0,
            'no rim was found, so the step handed over to drawing one and there was no type prompt to keep');
        }
        /*
         * u8 and u8b are about the ORIENTED ending. Step 2 opening empty needs a rim from the orientation
         * proposal to build its manual area from (`manualAreaPolicy(proposal.rim, ...)`), so a FAILED
         * orientation has no Step 2 to look at: `next()` returns a status instead of advancing. The two
         * checks are SAID to be skipped rather than silently dropped or counted as passing.
         */
        if (ways === 'mismatch') {
          await d.button('Next').click();
          await stepTo('Support area · 3 / 4', 120000);
          check('u8 no detected area: Step 2 opens with its message and Next stays off',
            await page.getByText('No support area was detected').first().isVisible() && await d.button('Next').isDisabled(), `status "${await d.status()}"`);
          const unpainted = (await d.props()).activeDental;
          check('u8b no detected area: paint starts from an empty manual-area policy, not from the cavity footprint', unpainted?.kind === 'legacy' && unpainted.origin === 'manual-area' && unpainted.stamps === 0, `policy ${JSON.stringify(unpainted)}`);
          await d.button('Back').click();
          await stepTo('Print angle · 2 / 4');
        } else {
          /*
           * COUNTED, NOT JUST SAID. `note` only prints: it does not touch `skippedByDesign`, so this
           * pair went missing from the tally and the walk's own count check could only ever be
           * calibrated for ONE of the two endings. It passed here because this machine's fixture
           * takes the rim ending every time; a fixture with a central opening would have run two
           * extra checks and failed the count with nothing wrong.
           */
          skippedByDesign += 2;
          note('u8 / u8b skipped: both need the oriented ending (Step 2 builds its empty area from the orientation proposal), and this fixture was handed to rim define mode instead');
          /*
           * THE OLD DILEMMA HERE IS ANSWERED. This used to press Next against a failure notice whose own
           * words said "rotate it with the gizmo, then press Next" while Next could not possibly advance,
           * and recorded the contradiction for the owner to settle. The handover settles it: there is no
           * notice to press Next on any more, so the step no longer tells the operator to do something it
           * will refuse. What is left to check is that the step's own way out works - Rim is Step 1 since round 39,
           * so its Back goes to the files.
           */
          await page.locator('[data-ui="rim-back"]').click();
          await page.waitForSelector('.items-page', { timeout: 20000 });
        }
        // BOTH BRANCHES MUST LEAVE THE APP IN THE SAME PLACE. `backToStepOne` reloads and re-enters
        // the flow, so it converges from either branch whatever Back left on screen.
        if (ways === 'mismatch') await d.button('Back').click();
        await backToStepOne();
      } catch (error) {
        const said = `the app said "${await alertsNow()}" (${error.message.split('\n')[0]})`;
        if (u7Reported) note(`u7's scenario could not be left cleanly: ${said}`);
        else check('u7 a model with no central opening names the aligner type as a way out instead of silently continuing', false, said);
        await backToStepOne();
      }

      const dropped = Date.now();
      // Step 1's print-angle search (F): record whether its progress line showed.
      await page.evaluate(() => { window.__scanSeen = false; new MutationObserver(() => { if (/Scanning print angles \d+\/\d+/.test(document.body.innerText)) window.__scanSeen = true; }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
      /*
       * THE BLOCKING KIND OF WAITING, as the operator meets it (src/progress/README.md). Reading a
       * file is the one moment nothing else can be done, so it is `blocking`: one word in the middle
       * of the view, the sentence under it, and an indicator saying the app has not stopped. It was a
       * heading on a veil with NO indicator at all - the reader was told what was happening and given
       * no sign it was still going. Watched for BEFORE the drop, because it is gone within seconds.
       */
      const waiting = (type) => page.locator(`[data-ui="progress-${type}"]`);
      const blockingSeen = page.waitForSelector('[data-ui="progress-blocking"]', { timeout: 30000 })
        .then(async () => ({
          text: (await waiting('blocking').innerText()).replace(/\s+/g, ' ').trim(),
          spins: await waiting('blocking').locator('.progress-indicator--spinner').count(),
        }))
        .catch(() => null);
      /*
       * AND THE STEP KIND, which follows it: the print-angle scan. The model is being worked on and
       * the view still turns under it. The scan counts its own work, so this one is allowed a number
       * and a bar - a job that cannot count gets neither.
       *
       * WATCHED FROM INSIDE THE PAGE, not with `waitForSelector`. The indicator lives for as long as
       * the scan does and the page reloads around it, and a selector wait rejects on a navigation
       * rather than carrying on. A MutationObserver just records that it was there, the way the scan
       * text is already recorded for f1.
       */
      await page.evaluate(() => {
        window.__stepWaits = [];
        const look = () => {
          /*
           * EVERY step wait on screen, not `querySelector`'s first. Two can show at once - the area
           * detector spinning while the print-angle scan counts - and looking at only the first made
           * the scan invisible to this check and produced a reported gap that did not exist.
           */
          for (const at of document.querySelectorAll('[data-ui="progress-step"]')) {
            const seen = {
              measured: at.querySelectorAll('.progress-indicator--bar.is-measured').length,
              spinner: at.querySelectorAll('.progress-indicator--spinner').length,
              percent: at.querySelectorAll('.progress-percent').length,
              // Without the number, so a percentage ticking does not fill this with one entry per tick.
              text: at.innerText.replace(/\s+/g, ' ').replace(/\d+%/, '').trim().slice(0, 40),
            };
            if (!window.__stepWaits.some((was) => was.text === seen.text && was.measured === seen.measured)) {
              window.__stepWaits.push(seen);
            }
          }
        };
        new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
        look();
      });
      await drop(reference);
      const blocking = await blockingSeen;
      check('u8c reading a file blocks, with one word, the sentence under it and a live indicator',
        Boolean(blocking) && /LOADING|読み込み|載入/i.test(blocking.text)
          && /Checking and orienting/i.test(blocking.text) && blocking.spins === 1,
        blocking ? `"${blocking.text.slice(0, 64)}", spinners ${blocking.spins}` : 'never appeared');
      await stepTo('Review the orientation', 180000);
      check('u8d the blocking wait is gone once the aligner is read', (await waiting('blocking').count()) === 0);
      /*
       * Read AFTER the step settles: the work being watched for runs on the way here, so asking any
       * earlier asks before it has had a chance to happen.
       *
       * THE RULE, BOTH WAYS, IN THE RUNNING APP rather than only in a unit test. One load shows both
       * kinds of step job, and each must say exactly what it knows:
       *   - "Detecting the support area" is ONE call into the core - a start, an end, nothing between.
       *     It spins, with no number and no filling bar. A number here would be one nobody measured.
       *   - "Scanning print angles" counts its own tilts, so it gets a real percentage and a bar.
       */
      const steps = await page.evaluate(() => window.__stepWaits ?? []);
      const told = steps.map((seen) => `"${seen.text}" measured=${seen.measured} percent=${seen.percent} spinner=${seen.spinner}`).join(' | ') || 'none';
      const unmeasured = steps.filter((seen) => seen.measured === 0);
      const measured = steps.filter((seen) => seen.measured === 1);
      check('u8e a step job says exactly what it knows: a number only when it counted one',
        unmeasured.length > 0 && unmeasured.every((seen) => seen.percent === 0 && seen.spinner === 1)
          && measured.length > 0 && measured.every((seen) => seen.percent === 1 && seen.spinner === 0),
        `${steps.length} step waits: ${told}`);
      /** The angle the dial shows in its middle, e.g. "44.5" + the degree sign. */
      const angleText = () => page.locator('.print-angle [data-ui="tilt-dial-value"]').textContent().catch(() => '');
      /** The stable band, which used to be part of the same sentence. */
      const rangeText = () => page.locator('.print-angle .orient-range').textContent().catch(() => '');
      /*
       * WHY THIS ANGLE, read where it now lives. `.tilt-flags` was a line under the dial and went when Step 1
       * was rebuilt around the dial; the verdict and the broken rules are in the debug tool now. The tool
       * opens shut on purpose (it is a tool for looking into the app, not part of it), so this opens it once
       * and leaves it open for the checks that follow.
       */
      const debugTitle = page.locator('[data-ui="debug-layers-title"]');
      const openDebug = async () => {
        if ((await debugTitle.getAttribute('aria-expanded')) !== 'true') { await debugTitle.click(); await d.idle(300); }
      };
      const angleVerdict = async () => {
        await openDebug();
        return page.locator('[data-ui="debug-angle"]').innerText().catch(() => '');
      };
      await page.waitForSelector('.print-angle', { timeout: 120000 });
      note(`reference aligner read, oriented and its print angles scanned in ${Math.round((Date.now() - dropped) / 1000)} s`);
      check('u9 the dropped aligner is oriented with no button pressed, and the mesh check is clean', (await page.getByText('holes or non-manifold').count()) === 0 && (await page.getByText('could not be oriented').count()) === 0 && await d.button('Next').isEnabled());
      /*
       * A DETECTED RIM CAN BE CORRECTED, AND IT STARTS FROM DETECTION'S OWN LOOP (owner, 2026-11-09).
       *
       * Until today "Draw the rim" was HIDDEN once detection produced a proposal - `!dentalProposed`
       * in its `visible` - so an operator who could see the rim was wrong in one place had no way to
       * touch it and no recourse but to abandon the model. The rim decides the support area, which
       * decides where supports land, so that was a gap on the primary quantity.
       *
       * The press must do two things, and this checks both, because either alone would be a trap:
       * open rim define mode, AND arrive with detection's loop already placed as draggable anchors
       * (`seedRimDraft`). An empty drawing here would mean the operator pressed "correct this" and
       * was handed a bare model with their working rim thrown away - a worse offer than no button.
       *
       * THE COUNT IS THE POINT, AND THE BOUND IS A HUMAN ONE. The reference rim measures 19 handles
       * today. It measured 35 while `resamplePath` joined anchors with straight chords, and the owner
       * met that and called it near-impossible to edit - correctly, because with chords the only way
       * to hug a curving rim is to crowd the handles. A centripetal curve carries the same shape on
       * far fewer (`core/surfacePath/spline.ts`), so the thresholds could go to 12 mm and 45 degrees.
       *
       * The assertion is a RANGE rather than 19, because the exact count is detection's business and
       * pinning it would make this a test of the fixture. The range is what a person can work with:
       * enough handles to correct a local feature, few enough to see them all at once. The fidelity
       * that range costs is measured separately and precisely in `seedFromDetected.test.ts`, against
       * detection's own loop.
       */
      /*
       * SINCE 2026-11-28 A DETECTED RIM IS SHOWN, NOT SEEDED (docs/EDIT-WORKFLOW-PLAN.md section 7, R5). Seeding it
       * is what stacked nineteen handles in one spot at the front of this very aligner - its detected rim is a
       * projection fallback - and Done on ANY drawing replaces the detected area with an empty one
       * (`src/dental/rim/seedFromContour.real.test.ts`). So Edit rim opens on the detected rim with no points at all,
       * and drawing by hand is its own key, whose words carry the cost.
       */
      const editRim = d.button('Edit rim');
      const seedableBefore = { badge: (await badge()).trim(), shows: await editRim.count() };
      await editRim.click();
      await d.idle(1200);
      const pointsShown = await page.locator('[data-ui="rim-point-count-control"]').count();
      const byHandKey = await page.locator('[data-ui="rim-draw-by-hand"]').getAttribute('title').catch(() => '');
      const seededBadge = (await badge()).trim();
      check('u9b Edit rim on a DETECTED rim opens on that rim with no points placed, and drawing by hand names its cost',
        seedableBefore.shows === 1 && /Rim · 1 \/ 4/.test(seededBadge) && pointsShown === 0 && /replaces the detected support area/.test(byHandKey ?? ''),
        `button shown ${seedableBefore.shows}, badge was ${JSON.stringify(seedableBefore.badge)} now ${JSON.stringify(seededBadge)}, points readout ${pointsShown}, by-hand key "${byHandKey}"`);
      /*
       * DETECT AGAIN ON THE DETECTED RIM RUNS (owner, 2026-11-29: it was greyed, "a dead button"). It runs detection in
       * the worker and SAYS what it found; on this aligner that is the same rim, and nothing about the mode moves.
       * Waits for the settled line, not a transient one (the "Detecting..." line comes first).
       */
      const footerLine = () => page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
      await page.locator('[data-ui="rim-detect"]').click();
      const detectLine = await page.waitForFunction(() => /same rim|no rim this time|different rim/.test(document.querySelector('footer strong')?.innerText ?? ''),
        undefined, { timeout: 60_000 }).then(footerLine, footerLine);
      const afterDetectBadge = (await badge()).trim();
      // For the eye, as the other ux shots: BOTH loops of this ring aligner wear the rim colour in Edit rim (2026-11-29).
      await page.screenshot({ path: path.join(scratch, 'ux-u9b-edit-rim-detected.png') });
      check('u9b2 Detect again on the detected rim runs and says what it found, leaving Edit rim open',
        /Detection found the same rim/.test(detectLine) && /Rim · 1 \/ 4/.test(afterDetectBadge),
        `status ${JSON.stringify(detectLine)}, badge ${JSON.stringify(afterDetectBadge)}`);
      /*
       * SNAP RIM TAKES THE DETECTED LOOP on a real aligner (round 13: the mesh's own creases on a scan almost never close,
       * scripts/perf/snapLoopProbe.ts). After Draw the rim by hand, an armed click ANYWHERE on the model takes the
       * detected loop nearest it, as handles. A few spots are tried because the walk has no way to aim at the shell
       * rather than its opening; a click off the model does nothing, which is the rule. Detect again then throws the
       * drawing away and goes back to the detected rim, so the Cancel checks below meet the state they always did.
       */
      await page.locator('[data-ui="rim-draw-by-hand"]').click();
      await d.idle(500);
      await page.locator('[data-ui="rim-snap"]').click();
      await d.idle(200);
      const snappedPoints = async () => Number(((await page.locator('[data-ui="rim-point-count-control"]').innerText().catch(() => '0')) ?? '0').trim());
      for (const spot of [[0.5, 0.5], [0.42, 0.55], [0.58, 0.45], [0.5, 0.62], [0.36, 0.5], [0.64, 0.5]]) {
        if ((await snappedPoints()) > 0) break;
        await d.stroke(spot, spot, 1);
        await d.idle(800);
      }
      const snapLine = await footerLine();
      await page.screenshot({ path: path.join(scratch, 'ux-u9b3-snap-rim.png') });
      check('u9b3 Snap rim on a detected aligner takes the detected loop whole, as handles, in one click',
        (await snappedPoints()) >= 3 && /follows that edge loop/.test(snapLine),
        `points ${await snappedPoints()}, status ${JSON.stringify(snapLine)}`);
      await page.locator('[data-ui="rim-detect"]').click();
      await d.idle(800);
      /*
       * AND THINKING BETTER OF IT MUST COST NOTHING. Cancel is the way back, not Undo: the app's
       * history is scoped to the mode you are in ("Nothing to undo here: leave the mode to undo
       * earlier steps"), and the seed is placed as the mode opens. I had written in `App.tsx` that
       * the seed was one ordinary undo step; it is not, this check caught the claim, and the comment
       * was corrected rather than the check loosened.
       *
       * What has to hold is the safety property, and it is the one that matters on the primary
       * quantity: a Redraw the operator backs out of leaves the DETECTED rim exactly as it was. Step
       * 1 is back, the orientation still stands, and Next is still on - which it would not be if the
       * press had replaced the working rim on its way in.
       */
      // Rim is Step 1 since round 39: with nothing drawn (Detect again threw the drawing away) its Next keeps the rim.
      await d.button('Next').click();
      await d.idle(1500);
      const backAtStepOne = (await badge()).trim();
      check('u9c Next on Rim with nothing drawn leaves the detected rim exactly as it was',
        /Print angle/i.test(backAtStepOne) && !/Rim · 1 \/ 4/i.test(backAtStepOne) && await d.button('Next').isEnabled(),
        `badge ${JSON.stringify(backAtStepOne)}, Next enabled ${await d.button('Next').isEnabled()}`);
      /*
       * f0: STEP 1'S NOTE IS SEEN, not just laid out (UX sweep A1, 2026-11-29). The scene note ("Passes every rule." and
       * the rest) was a static grid item with no z-index, painted UNDER the canvas: present in the DOM, correct box,
       * invisible. The probe switches pointer events on for the measure only - `elementFromPoint` skips anything with
       * `pointer-events: none`, which this bubble has on purpose, so the plain probe answers "canvas" either way.
       */
      const noteSeen = await page.evaluate(() => {
        const note = document.querySelector('[data-ui="orient-note"]');
        if (!note) return 'no note';
        const all = [note, ...note.querySelectorAll('*')];
        all.forEach((element) => { element.style.pointerEvents = 'auto'; });
        const box = note.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        all.forEach((element) => { element.style.pointerEvents = ''; });
        return note.contains(top) ? 'on top' : `under ${top?.tagName}`;
      });
      check('f0 Step 1 note sits above the scene, where it can be read', noteSeen === 'on top', noteSeen);
      const angleDial = page.locator('.print-angle [data-ui="tilt-dial"]');
      const litTicks = await page.locator('.print-angle .tilt-dial-tick.is-on').count();
      const dialRange = await angleDial.evaluate((el) => [Number(el.getAttribute('aria-valuemin')), Number(el.getAttribute('aria-valuemax'))]);
      check('f1 Step 1 scans the print angles ("Scanning print angles i/n"), then shows the pick with its stable band',
        await page.evaluate(() => window.__scanSeen) && (await angleText()).startsWith('44.5') && (await rangeText()).includes('26.5') && (await rangeText()).includes('44.5'),
        `dial "${await angleText()}", band "${await rangeText()}"`);
      // The 1° step is what f3 proves, by pressing the arrow once and reading 45.5°.
      check('f2 the print-angle dial spans start ± 22° with the stable band lit around its arc',
        Math.abs(dialRange[0] - 24.4577512332) < 1e-6 && Math.abs(dialRange[1] - 68.4577512332) < 1e-6 && litTicks > 0,
        `range ${JSON.stringify(dialRange)}, lit ticks ${litTicks}`);
      await page.screenshot({ path: path.join(scratch, 'ux-a-step1-print-angle.png') });
      const pickRotation = (await d.props()).activeRotation;
      await angleDial.focus();
      await angleDial.press('ArrowRight');
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '').startsWith('45.5'), null, { timeout: 10000 }).catch(() => {});
      const turnedRotation = (await d.props()).activeRotation;
      check('f3 turning the dial one step turns the preview to that tilt and shows its rule flags (no tips in Step 1)',
        (await angleText()).startsWith('45.5') && JSON.stringify(turnedRotation) !== JSON.stringify(pickRotation)
          && /passes every rule/i.test(await angleVerdict()) && (await page.getByText('Proposed support tips').count()) === 0,
        `"${await angleText()}", verdict "${(await angleVerdict()).replace(/\s+/g, ' ').slice(0, 120)}", rotation ${JSON.stringify(pickRotation)} -> ${JSON.stringify(turnedRotation)}`);
      /*
       * f3b: A HAND-CHOSEN PRINT ANGLE SURVIVES LEAVING AND REOPENING IN THE SAME SITTING. The step's x keeps progress;
       * the deck's Start opens the same file; the dial must read the hand row and the model must not have turned.
       *
       * TRAP - WHAT THIS DOES NOT PROVE. It passed with the D6 fix switched off (probe, 2026-11-29): reopening the SAME
       * file reuses the session's scan cache (`useDentalFlow` startScan), which kept the hand row before D6 existed. The
       * path D6 changed is the FRESH scan - another file opened in between, or a saved project reopened - where only the
       * saved `orientChosen` flag remembers the choice. That path is f3c below, seen FAILING with the fix off (dial 44.5, the
       * model turned) - the probe f3b never had.
       */
      await page.locator('[data-ui="step-close"]').click();
      await page.waitForSelector('.items-page', { timeout: 20000 });
      /*
       * f3a: A FILE STARTED FROM THE BENCH KEEPS ITS TYPE ON THE DECK (UX sweep A12). Before the fix this deck showed the
       * aligner it was preparing as "Choose..." with no Start, and f3b could only go on by naming it again.
       */
      const startShown = await page.locator('[data-ui="items-start"]').isVisible().catch(() => false);
      const unnamed = await page.getByText('still needs a category').count();
      check('f3a a file started from the bench is on the deck with its type, so Start is there', startShown && unnamed === 0,
        `start ${startShown}, "needs a category" lines ${unnamed}`);
      if (!startShown) await answerCase(page);
      await page.locator('[data-ui="items-start"]').click();
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '') !== '', null, { timeout: 120000 }).catch(() => {});
      await d.idle(800);
      const reopenedRotation = (await d.props()).activeRotation;
      check('f3b a print angle chosen by hand is kept when the file is left and opened again in the same sitting',
        (await angleText()).startsWith('45.5') && JSON.stringify(reopenedRotation) === JSON.stringify(turnedRotation),
        `dial "${await angleText()}", rotation ${JSON.stringify(turnedRotation)} -> ${JSON.stringify(reopenedRotation)}`);
      /*
       * f3c: THE PATH D6 ACTUALLY CHANGED - A FRESH SCAN. f3b reopened the same file, which the session's scan cache
       * answers by itself (it passed with the fix off). Here a second copy of the aligner is opened in between, so the
       * cache holds IT; reopening the first can only keep its hand angle through the saved `orientChosen` flag.
       */
      await page.locator('[data-ui="step-close"]').click();
      await page.waitForSelector('.items-page', { timeout: 20000 });
      const rowId = async (index) => ((await page.locator('[data-ui^="items-row-"]').nth(index).getAttribute('data-ui')) ?? '').slice('items-row-'.length);
      const firstId = await rowId(0);
      await page.evaluate(async (file) => {
        const bytes = await (await fetch(`/mixodental/@fs/${file}`)).blob();
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'second-copy.stl'));
        const target = document.querySelector('.items-page') ?? document.body;
        for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }, PUBLIC_ALIGNER.replace(/\\/g, '/'));
      await page.waitForFunction(() => document.querySelectorAll('[data-ui^="items-row-"]').length === 2, null, { timeout: 60000 });
      await answerCase(page);
      const secondId = (await rowId(0)) === firstId ? await rowId(1) : await rowId(0);
      await page.locator(`[data-ui="items-open-${secondId}"]`).click();
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '') !== '', null, { timeout: 180000 }).catch(() => {});
      await d.idle(800);
      await page.locator('[data-ui="step-close"]').click();
      await page.waitForSelector('.items-page', { timeout: 20000 });
      await page.locator(`[data-ui="items-remove-${secondId}"]`).click();
      if (await page.locator('[data-ui="remove-ask-file"]').isVisible().catch(() => false)) await page.locator('[data-ui="remove-ask-file"]').click();
      await page.waitForFunction(() => document.querySelectorAll('[data-ui^="items-row-"]').length === 1, null, { timeout: 20000 }).catch(() => {});
      await page.locator(`[data-ui="items-open-${firstId}"]`).click();
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '') !== '', null, { timeout: 180000 }).catch(() => {});
      await d.idle(1200);
      const freshRotation = (await d.props()).activeRotation;
      check('f3c the hand angle survives another file opened in between (a fresh scan: only the saved flag remembers it)',
        (await angleText()).startsWith('45.5') && JSON.stringify(freshRotation) === JSON.stringify(turnedRotation),
        `dial "${await angleText()}", rotation ${JSON.stringify(turnedRotation)} -> ${JSON.stringify(freshRotation)}`);
      await angleDial.focus();
      await angleDial.press('End');
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '').startsWith('68.5'), null, { timeout: 10000 }).catch(() => {});
      const steep = await angleVerdict();
      // The rules are named in words a technician reads, not by the engine's own short ids (RULE_WORDS,
      // src/dental/angleEvidence.ts). The steepest tilt traps resin and sends supports through the shell.
      check('f4 the steepest tilt shows its failed rules by name',
        /breaks a rule/i.test(steep) && /Resin would be trapped/i.test(steep) && /Supports would cross/i.test(steep),
        `verdict "${steep.replace(/\s+/g, ' ').slice(0, 160)}"`);
      await d.button('Auto orientation').click();
      await page.waitForFunction(() => (document.querySelector('.print-angle [data-ui="tilt-dial-value"]')?.textContent ?? '').startsWith('44.5'), null, { timeout: 10000 }).catch(() => {});
      check('f5 Auto orientation returns the dial and the preview to the automatic pick',
        (await angleText()).startsWith('44.5') && JSON.stringify((await d.props()).activeRotation) === JSON.stringify(pickRotation), `"${await angleText()}"`);
      await d.button('Next').click();
      await stepTo('Support area · 3 / 4', 180000);
      await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 240000 });
      check('u10 Step 2 shows the detected area with tips, and Next is on', await d.button('Next').isEnabled() && (await page.getByText('No support area was detected').count()) === 0);
      check('u1b in Step 2 the generic left and right panels are absent and the viewport buttons stay', (await page.locator('.panel.left, .panel.right').count()) === 0 && await page.getByRole('button', { name: 'Fit view', exact: true }).isVisible());
      // F's confirm rule: the pick holds, or the angle moves to the next tilt and says so (D15).
      const movedNotes = await page.getByText('Print angle moved to').allInnerTexts();
      const movedTo = movedNotes.map((note) => note.match(/([\d.]+)°/)?.[1]).find(Boolean);
      const shownAngle = await angleText().catch(() => '');
      const held = movedNotes.length === 0 && JSON.stringify((await d.props()).activeRotation) === JSON.stringify(pickRotation);
      // After Next the Step 1 label is gone: a move shows as the notice plus a rotation other than the pick's.
      const movedAndShown = movedTo !== undefined && JSON.stringify((await d.props()).activeRotation) !== JSON.stringify(pickRotation);
      check('f6 Next confirmed the automatic pick with a real build: it held, or it moved with the notice and a new rotation', held || movedAndShown, `moved notes ${movedNotes}, angle ${shownAngle}, rotation ${JSON.stringify((await d.props()).activeRotation)} vs ${JSON.stringify(pickRotation)}`);
      await page.screenshot({ path: path.join(scratch, 'ux-a-step2.png') });
      // PD.1: the area is vermilion; overhang low points outside it come from the worker ~0.5 s after the area last changed, listed with Show me.
      await page.waitForTimeout(2500);
      const riskRows = await page.locator('.dental-risks li').count();
      const riskShows = await page.locator('.dental-risks li button').count();
      note(`PD.1 overhang low points outside the default area on the reference aligner: ${riskRows}`);
      check('u10c Step 2 lists each low point outside the area with a Show me button', riskRows === riskShows, `${riskRows} rows, ${riskShows} buttons`);
      /*
       * u10r: A FILE LEFT AT STEP 2 REOPENS AT STEP 2 (UX sweep D3, Fable's ruling, 2026-11-29). Reopening used to run
       * Step 1 again, whose turn clears Step 2's hand work - after the x had said "Kept". The x must say where it will
       * open, and the reopen must land on Step 2 with the same rotation and the same tips.
       */
      const rotationBefore = JSON.stringify((await d.props()).activeRotation);
      const areaTipsBefore = await page.locator('[data-ui="dental-tip-count"] .num').innerText().catch(() => '');
      await page.locator('[data-ui="step-close"]').click();
      await d.idle(800);
      const keptLine = (await page.locator('footer').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
      await page.locator('.items-row', { hasText: 'reference-aligner' }).locator('[data-ui^="items-open-"]').first().click();
      const reopenedAtTwo = await page.waitForFunction(() => (document.querySelector('.edit-badge')?.textContent ?? '').includes('Support area · 3 / 4'),
        null, { timeout: 60000 }).then(() => true, () => false);
      await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 120000 }).catch(() => {});
      const rotationAfter = JSON.stringify((await d.props()).activeRotation);
      const areaTipsAfter = await page.locator('[data-ui="dental-tip-count"] .num').innerText().catch(() => '');
      check('u10r a file left at Step 2 says so and reopens at Step 2, angle and tips intact',
        /Kept .+ at Step 2/.test(keptLine) && reopenedAtTwo && rotationAfter === rotationBefore && areaTipsAfter === areaTipsBefore,
        `line "${keptLine.slice(-90)}", at Step 2 ${reopenedAtTwo}, rotation ${rotationBefore} -> ${rotationAfter}, tips ${areaTipsBefore} -> ${areaTipsAfter}`);
      await page.screenshot({ path: path.join(scratch, 'pd1-step2-area.png') });
      // Step 2 controls (unit B): Paint / Erase anywhere, Area width, Area position and Support density, all live.
      const bar = page.locator('.dental-brush');
      check('u10b Step 2 offers Paint and Erase and the Area width, Area position and Support density sliders (no hidden setback)',
        await bar.getByRole('button', { name: 'Paint', exact: true }).isVisible() && await bar.getByRole('button', { name: 'Erase', exact: true }).isVisible() &&
        await page.locator('.dental-tuning label').filter({ hasText: 'Area width' }).isVisible() && await page.locator('.dental-tuning label').filter({ hasText: 'Area position' }).isVisible() &&
        await page.locator('.dental-tuning label').filter({ hasText: 'Support density' }).isVisible() && (await page.getByText('Rim setback').count()) === 0);
      const tipCount = async () => Number((await page.locator('[data-ui="dental-tip-count"] .num').innerText().catch(() => '0')) || 0);
      /** Waits for the retune and the tip preview it starts to finish; returns the time since `t0`. */
      const step2Settled = async (t0) => {
        await page.waitForFunction(() => /Updating support area|Finding safe/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
        await page.waitForFunction(() => !/Updating support area|Finding safe/.test(document.body.innerText) && Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 120000 });
        return Date.now() - t0;
      };
      const nudge = async (name, presses) => {
        const input = page.locator('.dental-tuning label').filter({ hasText: name }).locator('input');
        await input.focus();
        const t0 = Date.now();
        for (let k = 0; k < presses; k += 1) await input.press('ArrowRight');
        return step2Settled(t0);
      };
      const area0 = (await d.props()).activeDental;
      const widthMs = await nudge('Area width', 2);
      const area1 = (await d.props()).activeDental;
      check('u10c Area width widens the area and moves the tip preview onto its middle line',
        area1.tuning?.stripWidthMm > area0.tuning?.stripWidthMm && area1.faces > area0.faces && area1.tips !== area0.tips,
        `width ${area0.tuning?.stripWidthMm} -> ${area1.tuning?.stripWidthMm} mm, faces ${area0.faces} -> ${area1.faces}, tips ${area0.tips} -> ${area1.tips}, ${widthMs} ms`);
      const positionMs = await nudge('Area position', 3);
      const area2 = (await d.props()).activeDental;
      check('u10d Area position moves the area off the edge and the tips with it',
        area2.tuning?.positionMm > area1.tuning?.positionMm && area2.faces !== area1.faces && area2.tips !== area1.tips,
        `position ${area1.tuning?.positionMm} -> ${area2.tuning?.positionMm} mm, faces ${area1.faces} -> ${area2.faces}, tips ${area1.tips} -> ${area2.tips}, ${positionMs} ms`);
      note(`u10 live Step 2 updates (key press to tip preview, one debounce and one worker job included): width ${widthMs} ms, position ${positionMs} ms`);
      // Paint on the aligner body, well away from both edges (bottom view): new tips there; Erase the same stroke removes them.
      const bodyStrokes = [[[0.37, 0.47], [0.42, 0.52]], [[0.57, 0.62], [0.62, 0.55]], [[0.38, 0.42], [0.43, 0.47]]];
      /*
       * A STEP OPENS ON SELECT, the way a drawing program opens on the arrow: Select reads the model
       * without changing it, so until the operator picks a brush a drag marks nothing.
       *
       * This has to run HERE, at Step 2's own entry, before anything picks a tool - every other check in
       * this section clicks its tool first, which is exactly why the whole suite went on passing while the
       * app still opened on Paint. Checking it anywhere later would mean re-entering a step, and entering
       * Step 3 starts a support build just to read a button.
       */
      {
        const pressedNow = async () => {
          for (const name of ['Paint', 'Erase', 'Add', 'Select']) {
            if ((await bar.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')) === 'true') return name;
          }
          return '';
        };
        const opened = await pressedNow();
        check('u10g Step 2 opens on Select, the tool that changes nothing', opened === 'Select', `pressed "${opened}"`);
        const quiet = (await d.props()).activeDental?.stamps ?? 0;
        await d.measureCanvas();
        await d.stroke(...bodyStrokes[0], 20);
        await d.idle(600);
        const inert = (await d.props()).activeDental?.stamps ?? 0;
        check('u10h resting on Select, a drag on the model marks nothing', inert === quiet, `stamps ${quiet} -> ${inert}`);
        /*
         * That drag TURNED THE VIEW, which is exactly what it is meant to do - and it leaves the model at a
         * new angle for everything below, which aims at the canvas by fraction. Drag the same stroke
         * BACKWARDS to put the camera where it was: the orbit follows the pointer, so the reverse undoes
         * it. (A Fit view key would reframe rather than restore, and is not in this step's chrome.)
         */
        await d.stroke(bodyStrokes[0][1], bodyStrokes[0][0], 20);
        await d.idle(600);
        await d.measureCanvas();

        /*
         * GOING BACK GOES OUT ONE LEVEL, AND THE STEP RESTS ON SELECT. Esc used to leave the WHOLE dental
         * flow from inside a tool; then it emptied the hand, which is a state no drawing program has. Now
         * it picks Select back up - the tool that changes nothing - and only leaves the flow from there.
         * The badge check is the point of the whole case: if Esc took the flow with it, there would be no
         * Step 2 badge left to read.
         */
        const stepBadge = async () => (await page.locator('.edit-badge').first().textContent()) ?? '';
        const putDown = () => bar.getByRole('button', { name: 'Put it down', exact: true });

        check('u10i there is no separate way to put a tool down: Select is on the switch',
          (await putDown().count()) === 0, `Put it down keys: ${await putDown().count()}`);

        await bar.getByRole('button', { name: 'Paint', exact: true }).click();
        await page.keyboard.press('Escape');
        await d.idle(300);
        const afterEsc = await pressedNow();
        check('u10j Esc goes back to Select and the step stays',
          afterEsc === 'Select' && /Support area/i.test(await stepBadge()),
          `pressed "${afterEsc}", badge "${(await stepBadge()).slice(0, 24)}"`);

        /*
         * Picking a tool only ever picks it: the keys P/E/A/S run the same path, so a toggle would make
         * "press A to put Add in hand" depend on what was in hand before - which this walk caught once,
         * pressing `a` before setting Click reach and finding the field gone.
         */
        await bar.getByRole('button', { name: 'Paint', exact: true }).click();
        const armedAgain = await pressedNow();
        await bar.getByRole('button', { name: 'Paint', exact: true }).click();
        await d.idle(300);
        const stillArmed = await pressedNow();
        check('u10k picking the tool already in hand leaves it in hand, so its key stays idempotent',
          armedAgain === 'Paint' && stillArmed === 'Paint', `armed "${armedAgain}" -> pressed "${stillArmed}"`);

        // Select is the first segment, and one of the four is always pressed: the switch is never empty.
        const tools = bar.locator('[aria-label="Dental area tools"] button');
        const first = ((await tools.first().textContent()) ?? '').trim();
        await bar.getByRole('button', { name: 'Select', exact: true }).click();
        await d.idle(300);
        const afterKey = await pressedNow();
        check('u10l Select comes first on the switch and the switch always has one pressed',
          first === 'Select' && afterKey === 'Select', `first "${first}", pressed "${afterKey}"`);
      }

      const paintStroke = async (kind) => {
        await bar.getByRole('button', { name: kind, exact: true }).click();
        await d.measureCanvas();
        for (const [from, to] of bodyStrokes) {
          const stamps = (await d.props()).activeDental?.stamps ?? 0;
          const t0 = Date.now();
          await d.stroke(from, to, 20);
          // The drag itself is one frame per pointer move (about 0.1 s each in software GL); the
          // update is timed from the release.
          const released = Date.now();
          if (((await d.props()).activeDental?.stamps ?? 0) > stamps) return { stroke: [from, to], ms: await step2Settled(t0), drag: released - t0, update: Date.now() - released };
          // The drag began off the model and turned the view: put the view back and try the next spot.
          await page.getByRole('button', { name: 'Bottom view', exact: true }).click();
          await d.idle(800);
        }
        return undefined;
      };
      const tipsBefore = await tipCount();
      const painted = await paintStroke('Paint');
      const paintedTips = await tipCount();
      await page.screenshot({ path: path.join(scratch, 'ux-a-step2-painted.png') });
      check('u10e Paint outside the detected strip adds support tips there, and the status says so',
        painted !== undefined && paintedTips > tipsBefore && /Dental support area painted/.test(await d.status()),
        `tips ${tipsBefore} -> ${paintedTips}, ${painted ? `${painted.ms} ms (drag ${painted.drag} ms, release to tip preview ${painted.update} ms)` : 'no stroke reached the model'}`);
      if (painted) {
        await bar.getByRole('button', { name: 'Erase', exact: true }).click();
        const t0 = Date.now();
        await d.stroke(...painted.stroke, 20);
        const released = Date.now();
        const eraseMs = await step2Settled(t0);
        const erasedTips = await tipCount();
        check('u10f Erase over the same place removes the area and its tips again',
          erasedTips < paintedTips && erasedTips <= tipsBefore + ERASE_RESIDUE && /Dental support area erased/.test(await d.status()),
          `tips ${paintedTips} -> ${erasedTips} (before paint ${tipsBefore}), ${eraseMs} ms (drag ${released - t0} ms, release to tip preview ${t0 + eraseMs - released} ms)`);
      }

      // B3: Step 2's four tools, their keys, Add (exact hit, snapping, the up-facing warning) and Select with Delete.
      {
        const tools = bar.getByRole('group', { name: 'Dental area tools' });
        const pressedTool = async () => { for (const name of ['Paint', 'Erase', 'Add', 'Select']) if ((await tools.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')) === 'true') return name; return ''; };

        // TRIMMED. Each tool key carries its picture as well as its word, so the raw text of the button is
        // the label wrapped in the whitespace around the icon. This check is about WHICH TOOLS ARE OFFERED,
        // not about how the markup is laid out, and it failed for years' worth of runs on that difference
        // alone - reporting an empty list, which said nothing about why.
        const toolNames = (await tools.getByRole('button').allTextContents()).map((name) => name.trim());
        // SELECT FIRST: the switch opens where a drawing program opens, on the tool that changes nothing.
        check('b3a Step 2 offers the four tools, Select first, then Paint, Erase and Add',
          toolNames.join('|') === 'Select|Paint|Erase|Add', `[${toolNames.join('|')}]`);
        const byKey = [];
        for (const key of ['p', 'e', 'a', 's']) { await page.keyboard.press(key); byKey.push(await pressedTool()); }
        check('b3b the keys P, E, A and S switch the tools', byKey.join('|') === 'Paint|Erase|Add|Select', byKey.join('|'));
        const unitNow = async () => (await d.props()).units[0];
        const reach = bar.locator('[data-ui="click-reach"] input');
        const setReach = async (value) => { await page.keyboard.press('a'); await reach.fill(value); await reach.press('Enter'); await previewReady(page); };
        const spots = [[0.38, 0.47], [0.42, 0.52], [0.57, 0.62], [0.5, 0.5], [0.44, 0.55], [0.53, 0.45], [0.47, 0.6], [0.62, 0.55]];
        /** Add at the first spot from `skip` on that takes a tip: the unit before and after, and the status line. */
        const addSomewhere = async (skip = 0) => {
          for (const spot of spots.slice(skip)) {
            await previewReady(page);
            const was = await unitNow();
            await page.mouse.click(...d.at(...spot));
            await d.idle(700);
            const now = await unitNow();
            if (now.manual === was.manual + 1) return { was, now, status: await d.status(), spot };
          }
          return undefined;
        };
        if (painted) {
          await page.keyboard.press('p');
          const shownBefore = await tipCount();
          const t0 = Date.now();
          await d.stroke(...painted.stroke, 20);
          await step2Settled(t0);
          const shownAfter = await tipCount();
          await page.keyboard.press('e');
          const t1 = Date.now();
          await d.stroke(...painted.stroke, 20);
          await step2Settled(t1);
          const hiddenAgain = await tipCount();
          check('b3c with the keys: Paint reveals suggested tips, Erase hides them again',
            shownAfter > shownBefore && hiddenAgain < shownAfter && hiddenAgain <= shownBefore + ERASE_RESIDUE,
            `tips ${shownBefore} -> ${shownAfter} -> ${hiddenAgain} (residue allowed ${ERASE_RESIDUE})`);
        }
        // Add with a tiny reach lands on the exact hit; the tip is a manual one and survives a density change.
        await setReach('0.1');
        const exact = await addSomewhere();
        check('b3d Add on the aligner places a manual tip at the hit and says so', exact !== undefined && exact.now.deleted === exact.was.deleted && exact.status === 'Support added.', exact ? `manual ${exact.was.manual} -> ${exact.now.manual}, deleted ${exact.was.deleted} -> ${exact.now.deleted}, status "${exact.status}", at ${exact.spot.join(',')}, tip ${JSON.stringify(exact.now.lastManual)}` : 'no spot took a tip');
        await nudge('Support density', 1);
        const kept = await unitNow();
        check('b3e a manual tip survives a density change', exact !== undefined && kept.manual === exact.now.manual, `manual ${exact?.now.manual} -> ${kept.manual}`);
        // Add within Click reach of a suggested tip (shown or hidden) lands on it: that tip is deleted in the same step, so the two never stand together.
        await setReach('40');
        const snapped = await addSomewhere(1);
        let undone;
        if (snapped) {
          await page.keyboard.press('Control+z');
          await d.idle(800);
          undone = await unitNow();
        }
        check('b3f Add within Click reach of a suggested tip takes its place in one step (manual +1, that tip deleted; one Undo gives both back)',
          snapped !== undefined && snapped.now.deleted === snapped.was.deleted + 1 && undone?.manual === snapped.was.manual && undone?.deleted === snapped.was.deleted,
          snapped ? `manual ${snapped.was.manual} -> ${snapped.now.manual} -> ${undone?.manual}, deleted ${snapped.was.deleted} -> ${snapped.now.deleted} -> ${undone?.deleted}` : 'no spot took a tip');
        // Select a tip (Click) and Delete: it is gone, and stays gone after the next rebuild.
        await previewReady(page);
        await page.keyboard.press('s');
        const tipsBeforeDelete = await tipCount();
        const beforeDelete = await unitNow();
        let picked = 0;
        for (const spot of spots) {
          await page.mouse.click(...d.at(...spot));
          await d.idle(500);
          picked = (await d.props()).selected;
          if (picked > 0) break;
        }
        await page.keyboard.press('Delete');
        await d.idle(500);
        await previewReady(page);
        const afterDelete = await unitNow();
        const tipsAfterDelete = await tipCount();
        check('b3g Select (Click) a tip and Delete removes it', picked === 1 && (await d.props()).selected === 0 && (beforeDelete.manual - afterDelete.manual) + (afterDelete.deleted - beforeDelete.deleted) === 1 && tipsAfterDelete === tipsBeforeDelete - 1,
          `selected ${picked}, manual ${beforeDelete.manual} -> ${afterDelete.manual}, deleted ${beforeDelete.deleted} -> ${afterDelete.deleted}, tips ${tipsBeforeDelete} -> ${tipsAfterDelete}`);
        await setReach('0.1');
        const rebuilt = await addSomewhere(2);
        await previewReady(page);
        const tipsAfterRebuild = await tipCount();
        check('b3h a deleted tip stays removed after the next rebuild', rebuilt !== undefined && tipsAfterRebuild === tipsAfterDelete + 1 && rebuilt.now.deleted === afterDelete.deleted, `tips ${tipsAfterDelete} -> ${tipsAfterRebuild}, deleted ${afterDelete.deleted} -> ${rebuilt?.now.deleted}`);
        // Select (Drag over) takes several tips, and Esc drops the selection before it leaves the step.
        await page.keyboard.press('s');
        const howToSelect = page.getByRole('group', { name: 'How to select' });
        await howToSelect.getByRole('button', { name: 'Drag over', exact: true }).click();
        await d.idle(500);
        await d.stroke([0.38, 0.5], [0.62, 0.5], 25);
        const swept = await d.settle();
        await page.keyboard.press('Escape');
        await d.idle(400);
        check('b3i Select (Drag over) takes several tips, and Esc drops the selection first', swept.selected > 1 && (await d.props()).selected === 0 && (await page.locator('.edit-badge').textContent()).toLowerCase().includes('support area · 3 / 4'), `selected ${swept.selected}`);
        await howToSelect.getByRole('button', { name: 'Click', exact: true }).click();
        // Add on a spot that faces up shows the warning on the status line.
        await page.keyboard.press('a');
        const up = await addOnUpFacingSpot(page, 'This spot faces up, so a tip here may not hold.');
        check('b3j Add on an up-facing spot still adds, and the status line warns that it may not hold', up.found && up.added, `${up.status} (${up.tried.join(' ')})`);
        await page.getByRole('button', { name: 'Bottom view', exact: true }).click();
        await d.idle(600);
      }
      await d.button('Back').click();
      await stepTo('Print angle · 2 / 4');
      check('u11 Back from Step 2 returns to Step 1 with the oriented aligner kept', await d.button('Next').isEnabled() && (await page.getByText('Place the aligner file here').count()) === 0);
      await leaveToBench(page);
      await page.waitForFunction(() => !document.querySelector('.edit-badge'), null, { timeout: 5000 });
      const left = await d.counts();
      check('u12 leaving Step 1 for the bench keeps the aligners on the plate without supports', (await page.locator('.panel.left [inert]').count()) === 0 && Number(await objects()) >= 1 && left.auto === 0, `objects ${await objects()}, automatic supports ${left.auto}`);
    }

    // x. Dental flow, Step 3 and finish: two aligners end to end (the repo's reference aligner twice).
    if (runs('x')) {
      currentSection = 'x';
      const reference = PUBLIC_ALIGNER;
      const drop = (file) => page.setInputFiles('input[aria-label="Choose aligner file"]', file);
      const stepTo = async (text, ms = 20000) => page.waitForFunction((word) => (document.querySelector('.edit-badge')?.textContent ?? '').toLowerCase().includes(word.toLowerCase()), text, { timeout: ms });
      const objects = async () => (await page.locator('footer').innerText()).match(/(\d+) objects?/)?.[1];
      const label = page.locator('.dental-side input.dental-label');
      /** A Step 3 control by its stable name, e.g. `aligner-tip-size` (docs/ui-styling.md). */
      const named = (ui) => page.locator(`.dental-side [data-ui="${ui}"] input`);
      /**
       * Step 3 leads with the verdict and keeps the settings behind a folded Adjust, as denture Step 2 does,
       * so anything that reads a setting opens Adjust first. It remembers its state for the session, hence
       * the check before the click.
       */
      const openAdjust = async (name = 'aligner-adjust') => {
        const title = page.locator(`[data-ui="${name}-title"]`);
        if ((await title.getAttribute('aria-expanded')) === 'false') await title.click();
        await d.idle(400);
      };
      /** The same, for the step's verdict line. */
      const openDetails = async (name = 'aligner') => {
        const toggle = page.locator(`[data-ui="${name}-review-details-toggle"]`);
        if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
        await d.idle(400);
      };
      const slider = (ui) => named(ui);
      /** One aligner from a fresh entry (first) or from Step 1 through to Step 3, supports built. */
      const toStep3 = async (first) => {
        if (first) {
          await page.goto(url);
          await enterEditor(page);
          await d.button('Aligner Support Production').click();
        }
        await stepTo('Print angle · 2 / 4');
        await drop(reference);
        await stepTo('Review the orientation', 180000);
        await d.button('Next').click();
        await stepTo('Support area · 3 / 4', 180000);
        await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 240000 });
        if (first) check('x0 Step 2 no longer carries the Tree and Brace toggles', (await page.getByText('Tree branches').count()) === 0 && (await page.getByText('Cross-braces').count()) === 0);
        await d.button('Next').click();
        await stepTo('Supports · 4 / 4', 240000);
        await page.waitForFunction((want) => { const on = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().toLowerCase() === want); return on && !on.disabled; }, WAY_ON.toLowerCase(), { timeout: 300000 });
        await d.quiet();
      };
      const wait = async (ok, what, ms = 240000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ok()) return true; await d.idle(300); } throw new Error(`timed out: ${what}`); };

      await toStep3(true);
      /*
       * x0p: THE PARITY CHECK. The same reference aligner, through the step screens by hand here and
       * through the deck's queue in `m12`, with the same recipe (Type default on both) - so the two
       * must place the SAME supports. If they ever differ, auto-gen is quietly making different
       * supports from the editor for one model, which is the worst defect this feature can have and
       * the reason `src/dental/stages.ts` exists at all.
       *
       * EXACT, NOT APPROXIMATE. Both paths call one implementation of every decision, so there is
       * no tolerance to justify; a difference of one tip is a difference.
       *
       * WHAT IT COMPARES IS THE COUNTS - automatic, manual and removed - and NOT the positions,
       * because the deck reports counts and nothing on screen exposes a tip's coordinates. So it
       * would pass with the same number of tips in different places. The position-level agreement is
       * proved separately and under Node, on a real customer scan, by `pipeline.real.test.ts`:
       * running the same model twice gives byte-identical contact positions, and every settings key
       * the print-angle confirm was judged with equals what the finished unit carries. Between the
       * two there is no gap worth a tolerance - but saying "exact" without this paragraph would be
       * claiming more than this check performs.
       */
      const handTally = await d.counts();
      if (autoGenTally === undefined) {
        skippedByDesign += 1;
        note('x0p parity with auto-gen: skipped, section m did not run in this pass');
      } else {
        const same = handTally.auto === autoGenTally.auto && handTally.manual === autoGenTally.manual
          && handTally.removed === autoGenTally.removed;
        check('x0p the step screens and auto-gen build the SAME supports for the same model',
          same,
          `by hand ${JSON.stringify(handTally)}, auto-gen ${JSON.stringify(autoGenTally)}`);
      }
      await d.measureCanvas();
      await page.screenshot({ path: path.join(scratch, 'ux-c-step3-1440x900.png') });
      // The finish controls stay in view without scrolling, at the walk size and at 1280x720.
      const finishInView = () => page.evaluate(({ back, wayOn, another }) => {
        const side = document.querySelector('.dental-side');
        // Exit lives in the header, not in the step panel, so it is always on screen and not checked here.
        const names = [back, wayOn, another];
        const boxes = names.map((name) => [...side.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().toLowerCase() === name.toLowerCase())?.getBoundingClientRect());
        // The ID label moved into Adjust when Step 3 took the denture Step 2 shape, so it is no longer one
        // of the controls that has to be in view to finish.
        return boxes.every((r) => r && r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0);
      }, { back: 'Back', wayOn: WAY_ON, another: 'Add another aligner' });
      const at1440 = await finishInView();
      await page.setViewportSize({ width: 1280, height: 720 });
      await d.idle(600);
      await page.getByRole('button', { name: 'Fit view', exact: true }).click({ timeout: 5000 });
      await d.idle(1200);
      await page.screenshot({ path: path.join(scratch, 'ux-c-step3-1280x720.png') });
      const at1280 = await finishInView();
      await page.setViewportSize(VIEWPORT);
      await d.idle(600);
      await d.measureCanvas();
      check(`x1b Step 3 finish controls (Back, Exit, ${WAY_ON}, Add another aligner) are in view without scrolling at 1440x900 and 1280x720`, at1440 && at1280, `1440x900 ${at1440}, 1280x720 ${at1280}`);
      await openDetails();
      await openAdjust();
      // textContent, not innerText: the theme sets every panel title in caps, so "Problems" reads "PROBLEMS".
      const side = (await page.locator('.dental-side').textContent()).toLowerCase();
      check(`x1 Step 3 lists tip size, lift height, raft, Tree, Brace, the support tools, problems, the ID label, ${WAY_ON} and Add another aligner`,
        ['tip size', 'lift height', 'raft', 'tree branches', 'cross-braces', 'drag over', 'problems', 'id label', WAY_ON.toLowerCase(), 'add another aligner'].every((word) => side.includes(word)), side.replace(/\s+/g, ' ').slice(0, 200));
      // U1: every notice in the panel uses its full width, its buttons on their own row below the text, inside the scroll content.
      const notices = await page.evaluate(() => {
        const panel = document.querySelector('.dental-side');
        const box = panel.getBoundingClientRect();
        const rows = [...panel.querySelectorAll('.dental-block li')];
        return {
          count: rows.length,
          scrolls: getComputedStyle(panel).overflowY === 'auto' && [...panel.querySelectorAll('.dental-scroll, .dental-block')].every((el) => getComputedStyle(el).overflowY === 'visible'),
          bad: rows.filter((row) => {
            const r = row.getBoundingClientRect();
            const text = row.querySelector('.problem-text')?.getBoundingClientRect();
            const buttons = [...row.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
            const inside = r.left >= box.left && r.right <= box.right + 1 && row.offsetTop + row.offsetHeight <= panel.scrollHeight + panel.scrollTop + 1000;
            return !(inside && text && text.right <= box.right + 1 && buttons.every((b) => b.top >= text.bottom - 1 && b.right <= box.right + 1 && b.bottom <= r.bottom + 1));
          }).length,
        };
      });
      check('u1c Step 3 panel is one scroll area (the blocks do not scroll) and each notice shows in full: text on top, buttons on their own row below', notices.scrolls && notices.bad === 0, JSON.stringify(notices));
      check('b3k Step 3 shows no Paint, Erase or density', (await page.getByRole('button', { name: 'Paint', exact: true }).count()) === 0 && (await page.getByRole('button', { name: 'Erase', exact: true }).count()) === 0 && !side.includes('Support density') && !side.includes('Dental area tools'), side.replace(/\s+/g, ' ').slice(0, 160));
      const switchOn = (ui) => named(ui).isChecked();
      await openAdjust();
      const startValues = { tip: await slider('aligner-tip-size').inputValue(), lift: await slider('aligner-lift-height').inputValue(), tree: await switchOn('aligner-tree-branches'), brace: await switchOn('aligner-cross-braces'), raft: await switchOn('aligner-raft') };
      check('x1c Step 3 starts with the aligner type defaults: 0.45 mm tip, 3.5 mm lift, raft on, Tree off, Brace on (D21)',
        Number(startValues.tip) === 0.45 && Number(startValues.lift) === 3.5 && startValues.raft && !startValues.tree && startValues.brace, JSON.stringify(startValues));
      check('x2 the ID label field starts as X and is reachable by its name', (await label.inputValue()) === 'X' && (await page.getByLabel('ID label', { exact: true }).count()) >= 1, `value "${await label.inputValue()}"`);
      await label.fill('');
      await label.pressSequentially('a-1b_$%é .');
      const typed = await label.inputValue();
      await label.fill('abcdefghijkl');
      const capped = await label.inputValue();
      check('x3 the Label field takes only A-Z 0-9 and -, uppercases letters, and stops at 8 characters', typed === 'A-1B' && capped === 'ABCDEFGH', `typed "${typed}", long "${capped}"`);
      await label.fill('L-1');
      await d.idle(500);
      check('x4 the typed label is stored with the aligner', (await d.props()).units[0]?.label === 'L-1', `label "${(await d.props()).units[0]?.label}"`);

      // Delete a drag-selected group of supports, then add one by hand.
      await d.tool('drag').click();
      await d.idle(2500);
      const before = await d.counts();
      /*
       * SWEEP WHERE THE SUPPORTS ARE. These three lines ran from x 0.15 to 0.55 and found nothing, because
       * the aligner sits right of centre in Step 3 - its supports fall between about x 0.5 and x 0.76 - so
       * the strokes crossed empty plate and barely clipped its left edge. The Step 3 panel starts around
       * x 0.8, so the band from 0.3 to 0.78 is canvas the pointer can use.
       *
       * It sweeps a ladder of lines across that band rather than trusting any one of them: where the model
       * lands depends on the print angle the step was entered with.
       */
      let picked = { selected: 0 };
      /** The sweep that actually caught supports: a line PROVED to cross the model, which x8 reuses. */
      let crossing;
      const sweeps = [0.42, 0.52, 0.62, 0.34, 0.7].map((fy) => [[0.32, fy], [0.78, fy]]);
      for (const [from, to] of [...sweeps, [[0.34, 0.34], [0.76, 0.68]], [[0.34, 0.68], [0.76, 0.34]]]) {
        await d.stroke(from, to, 24);
        picked = await d.settle();
        if (picked.selected > 0) { crossing = [from, to]; break; }
      }
      await page.screenshot({ path: path.join(scratch, 'ux-b-x6.png') });
      note(`x6 edit-count "${(await page.locator('.edit-count').allInnerTexts()).join('|')}", status "${await d.status()}"`);
      check('x6 Step 3 selects supports with the Support Edit Mode tools', picked.selected > 0, `selected ${picked.selected}`);
      // Delete is disabled with nothing selected, so clicking it would wait 30 s and then throw, taking
      // every check below it down with the run. If x6 found nothing, x7 has nothing to test and says so.
      const canDelete = picked.selected > 0 && await d.button('Delete').isEnabled().catch(() => false);
      if (canDelete) { await d.button('Delete').click(); await d.idle(800); }
      const afterDelete = await d.counts();
      check('x7 Delete removes the selected supports', canDelete && afterDelete.removed > before.removed,
        canDelete ? `removed ${before.removed} -> ${afterDelete.removed}` : 'nothing was selected to delete');
      await d.tool('add').click();
      let added = false;
      /** What the status said at the add, and once its build had landed (x8b). */
      const addSaid = { first: '', last: '' };
      /*
       * x8b READS A RECORD, NOT A SAMPLE. It used to read the status 500 ms after the click and expect "Adding a
       * support…" there. That held while a build took ~5 s; on 2026-12-03 the engine started keeping routes and
       * crossing answers between builds (docs/design.md round 41) and the build landed INSIDE the 500 ms, so the
       * sample saw "Support added." twice and failed a working app. A fixed wait steps over a short state (CLAUDE.md,
       * "Timeouts are not the fix"); this observer writes down every status the footer shows, in order, and the
       * check reads the ones after the click that added the tip.
       */
      await page.evaluate(() => {
        window.__statusSeen = [];
        const read = () => { const text = document.querySelector('footer strong')?.innerText ?? ''; if (text !== window.__statusSeen.at(-1)) window.__statusSeen.push(text); };
        read();
        new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      // The print angle (F) decides where the aligner sits in view: a few fixed spots, then a grid,
      // all left of the Step 3 panel (a click on the panel would change the tool).
      const grid = Array.from({ length: 12 }, (_, i) => 0.08 + i * 0.04).flatMap((x) => Array.from({ length: 8 }, (_, j) => [x, 0.36 + j * 0.04]));
      /*
       * START WHERE THE MODEL IS KNOWN TO BE. x6 above found a sweep that selected supports, so that
       * line crosses the aligner - which the fixed spots and the grid below only GUESS at. The guess
       * is good enough on this machine and was not in CI, where x8 went red with `manual 0 -> 0`
       * twice: the aligner sits where the print angle puts it, and a blind grid can miss it while
       * every other check on the page passes. Walking the proven line first costs nothing when the
       * guess would have worked anyway.
       */
      const along = crossing ? Array.from({ length: 11 }, (_, step) => {
        const t = step / 10;
        return [crossing[0][0] + (crossing[1][0] - crossing[0][0]) * t, crossing[0][1] + (crossing[1][1] - crossing[0][1]) * t];
      }) : [];
      for (const point of [...along, [0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.4, 0.4], [0.35, 0.65], ...grid]) {
        const [px, py] = d.at(...point);
        const mark = await page.evaluate(() => window.__statusSeen.length);
        await page.mouse.click(px, py);
        // A slow runner needs longer for the click's effect to reach the counts than this machine
        // does: x8 went red in CI with `manual 0 -> 0` and the PREVIOUS action's status still on
        // screen, which is what "the add had not landed yet" looks like from here.
        await d.idle(process.env.CI ? 1500 : 500);
        if ((await d.counts()).manual > afterDelete.manual) {
          added = true;
          // The first status this click produced (recorded, so a build that landed during the idle cannot hide it).
          addSaid.first = await page.evaluate((from) => window.__statusSeen.slice(from).find((text) => text !== '') ?? '', mark);
          break;
        }
      }
      let handWork = await d.counts();
      await page.screenshot({ path: path.join(scratch, 'ux-b-x8.png') });
      check('x8 Add supports adds one by hand', added, `manual ${afterDelete.manual} -> ${handWork.manual}, status "${await d.status()}"`);
      /*
       * x8b: A CLICKED SUPPORT IS SAID ONCE ITS BUILD HAS LANDED (owner's review, 2026-12-02: "adding support was very
       * slow, user may think it is not responding and click more and more"; `supports/addOutcome.ts`). Measured in the
       * app: the scene holds the tip in ~40 ms, its build lands ~5 s later and may leave it out - and the status had
       * already said "Support added.". Now the click answers "Adding a support…" at once, and only the build that holds
       * the tip turns that into "Support added." or the sentence saying the spot could not hold one.
       */
      for (let wait = 0; added && wait < 120 && !/^(Support added\.|No support was built there)/.test(addSaid.last); wait += 1) {
        addSaid.last = await d.status();
        if (!/^(Support added\.|No support was built there)/.test(addSaid.last)) await d.idle(500);
      }
      check('x8b a hand-added support says "Adding a support…" at once, then what its build made of it',
        added && /^Adding a support/.test(addSaid.first) && /^(Support added\.|No support was built there)/.test(addSaid.last), JSON.stringify(addSaid));

      /*
       * x8c: A HAND-ADDED SUPPORT THE BUILD LEFT OUT IS SHOWN AND CAN BE REMOVED (round 42 step 2). Until then the status
       * said "It is marked on the model; Details says why" and neither was true. Which spots the build leaves out is
       * the engine's call, so this PROBES: it adds at grid spots, Undoes each one that was built, and stops at the
       * first the build leaves out (round 37 saw most hand adds on this aligner left out, so a few tries suffice).
       * Then the Edit supports block must show the not-built row, Remove must take exactly those supports out in one
       * step, and Done must still be pressable once the rebuild lands.
       */
      {
        const notBuilt = page.locator('[data-ui="aligner-not-built"]');
        let found = await notBuilt.isVisible().catch(() => false);
        let tries = 0;
        for (const point of grid.slice(5)) {
          if (found || tries >= 24) break;
          const before = await d.counts();
          const [px, py] = d.at(...point);
          const mark = await page.evaluate(() => window.__statusSeen.length);
          await page.mouse.click(px, py);
          await d.idle(300);
          if ((await d.counts()).manual <= before.manual) continue;
          tries += 1;
          let said = '';
          for (let wait = 0; wait < 60 && !/^(Support added\.|No support was built there)/.test(said); wait += 1) {
            said = await page.evaluate((from) => window.__statusSeen.slice(from).find((text) => /^(Support added\.|No support was built there)/.test(text)) ?? '', mark);
            if (!said) await d.idle(500);
          }
          if (said.startsWith('No support was built there')) { found = true; break; }
          await page.keyboard.press('Control+z');
          await d.quiet();
        }
        await d.quiet();
        const shown = found && await notBuilt.isVisible().catch(() => false);
        const rowText = shown ? await notBuilt.innerText() : '';
        const n = Number(/^(\d+) added supports/.exec(rowText)?.[1] ?? (/^1 added support/.test(rowText) ? 1 : 0));
        const beforeRemove = await d.counts();
        if (shown) { await page.locator('[data-ui="aligner-not-built-remove"]').click(); await d.quiet(); }
        const afterRemove = await d.counts();
        const gone = shown && !(await notBuilt.isVisible().catch(() => false));
        /*
         * The way on stays pressable with hand supports left out (Fable, round 42): only a running build disables it.
         * The LAST key of the footer's step-nav row is the way on in both places this block appears: Done in Edit,
         * the step's way on (`reviewWayOn`) in Step 3. TRAP (Codex review, round 42): this used to look only for
         * `edit-done` and count its absence as a pass - and Step 3, where this runs, has no Done, so it passed vacuously.
         */
        const wayOn = page.locator('.dental-finish .step-nav button').last();
        const doneEnabled = (await wayOn.count()) > 0 && await wayOn.isEnabled().catch(() => false);
        await page.screenshot({ path: path.join(scratch, 'ux-b-x8c.png') });
        check('x8c a hand-added support the build left out is listed in Edit supports, and Remove takes exactly those out',
          shown && n > 0 && afterRemove.manual === beforeRemove.manual - n && gone && doneEnabled,
          `found ${found} after ${tries} tries, row "${rowText}", manual ${beforeRemove.manual} -> ${afterRemove.manual}, row gone ${gone}, Done enabled ${doneEnabled}`);
        handWork = afterRemove;
      }

      const raft = named('aligner-raft');
      await raft.uncheck();
      check('x5 raft off says the label needs it', await page.getByText('Turn the raft on to print it').isVisible());
      await raft.check();
      await d.quiet();
      // The raft switch rebuilt the supports: wait until the build is on screen before the brush needs it.
      await page.waitForFunction(() => !document.querySelector('footer .building'), null, { timeout: 120000 });
      await d.idle(2500);

      // A setting change regenerates and keeps the hand work.
      const yBefore = (await d.props()).units[0].pos[1];
      await slider('aligner-lift-height').focus();
      await slider('aligner-lift-height').press('ArrowRight');
      await wait(async () => Math.abs((await d.props()).units[0].pos[1] - yBefore) > 0.2, 'lift regenerated');
      await d.quiet();
      const afterLift = await d.counts();
      check('x9 a lift change regenerates the supports and keeps the manual edits', afterLift.manual === handWork.manual, `manual ${handWork.manual} -> ${afterLift.manual}, removed ${handWork.removed} -> ${afterLift.removed}, status "${await d.status()}"`);

      // Every Step 3 control: the Problems section greys while its change is on the way to a new verdict, then clears.
      {
        const problems = page.locator('.dental-side section[aria-busy]');
        await page.evaluate(() => {
          window.__staleSeen = 0;
          /*
           * RACE-FREE. This used to look the DOM up inside the callback and count what it found there.
           * MutationObserver BATCHES: if the panel greys and clears again between two batches, the lookup
           * at callback time sees neither state and the greying goes unrecorded - the check then reports
           * "stale seen 0x" for a panel that greyed perfectly well.
           *
           * The record's OLD VALUE cannot be missed that way. A class list that used to carry `is-stale`
           * is proof the panel was stale at that moment, whatever it says by the time this runs.
           */
          new MutationObserver((records) => {
            for (const record of records) {
              const was = record.oldValue ?? '';
              const now = record.target instanceof Element ? record.target.className : '';
              if (/\bis-stale\b/.test(was) || (typeof now === 'string' && /\bis-stale\b/.test(now))) window.__staleSeen += 1;
            }
          }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-busy'], attributeOldValue: true });
        });
        const verdictBack = async () => {
          await d.quiet();
          await page.waitForFunction(() => { const el = document.querySelector('.dental-side section[aria-busy]'); return el && !el.classList.contains('is-stale') && el.getAttribute('aria-busy') === 'false'; }, null, { timeout: 120000 });
        };
        const controls = [
          ['Tip size', async () => { await slider('aligner-tip-size').focus(); await slider('aligner-tip-size').press('ArrowRight'); }],
          ['Pillar size', async () => { await slider('aligner-pillar-size').focus(); await slider('aligner-pillar-size').press('ArrowRight'); }],
          ['Lift height', async () => { await slider('aligner-lift-height').focus(); await slider('aligner-lift-height').press('ArrowLeft'); }],
          ['Raft', async () => { const box = named('aligner-raft'); await box.uncheck(); await d.idle(700); await verdictBack(); await box.check(); }],
          ['Tree branches', async () => { await named('aligner-tree-branches').click(); }],
          ['Cross-braces', async () => { await named('aligner-cross-braces').click(); }],
        ];
        const outcome = [];
        for (const [name, act] of controls) {
          await page.evaluate(() => { window.__staleSeen = 0; });
          await act();
          await verdictBack();
          outcome.push(`${name}: stale seen ${await page.evaluate(() => window.__staleSeen)}x`);
        }
        const seenAll = outcome.every((line) => !line.endsWith(' 0x'));
        check('x9b each Step 3 control (Tip size, Pillar size, Lift height, Raft, Tree branches, Cross-braces) greys the Problems section until its new verdict arrives, then clears it', seenAll && (await problems.getAttribute('aria-busy')) === 'false', outcome.join('; '));
      }

      // Problems: the check runs inside the step and lists what it finds with Show and Fix.
      await d.button('Check for unsupported spots').click();
      await d.quiet();
      await d.idle(800);
      const listed = await page.locator('.dental-side .problems li').count();
      // The one outside-the-support-area note is informational: Show me only, no Fix.
      const notes = await page.locator('.dental-side .problems li:has(.problem-kind.outside)').count();
      check('x10 Check supports inside Step 3 reports into the problem list (each finding has Show me and Fix; the outside-area note only Show me)', listed === 0 || (await page.locator('.dental-side .problems li button').count()) >= 2 * listed - notes, `${listed} listed, ${notes} outside-area note`);
      if (listed > notes) {
        const addButton = page.locator('.dental-side [data-ui="edit-tool-add"]');
        await page.locator('.dental-side [data-ui="edit-tool-select"]').click();
        await d.idle(300);
        const addBefore = await addButton.getAttribute('aria-pressed');
        await page.locator('.dental-side .problems li').first().getByRole('button', { name: 'Fix' }).click();
        await d.idle(400);
        const addAfter = await addButton.getAttribute('aria-pressed');
        check('x11 Fix opens Add supports at the spot', addBefore === 'false' && addAfter === 'true', `Add supports pressed ${addBefore} -> ${addAfter}, status "${await d.status()}"`);
      }

      /*
       * Back asks first because the hand work would be lost; Stay keeps it.
       *
       * AND IT MUST NOT CLAIM A RE-ORIENT. An aligner's Back from Step 3 lands on STEP 2
       * (`stageBeforeSupports('reference-aligner') === 'area'`), so the supports are not going
       * anywhere. The first version of this check asserted the opposite sentence and passed - a
       * guard written from what I believed the code did rather than from what it does, which
       * enshrined the bug instead of catching it. This asserts both halves: what Back does cost,
       * and what it must not say.
       */
      await d.button('Back').click();
      const backAsk = await page.locator('.dental-confirm .edit-note').textContent();
      check('x12 Back from Step 3 names the manual edits it discards, and does NOT claim to re-orient',
        await page.getByText('Discard and go back').isVisible()
        && /manual support edits/.test(backAsk) && !/re-orient/i.test(backAsk),
        `ask "${backAsk}"`);
      await page.getByRole('button', { name: 'Stay' }).click();
      check('x13 Stay keeps Step 3 and the edits', (await page.locator('.edit-badge').textContent()).toLowerCase().includes('supports · 4 / 4') && (await d.counts()).manual === afterLift.manual);

      // First aligner finished with Add another aligner: back to Step 1 with the same type.
      await d.button('Add another aligner').click();
      await stepTo('Print angle · 2 / 4');
      check('x14 Add another aligner returns to Step 1 and asks for the next file, same type',
        await page.getByText('Place the aligner file here').isVisible() && (await page.getByRole('button', { name: 'Use the selected model' }).count()) === 0 && (await objects()) === '1');

      // Second aligner.
      await toStep3(false);
      await label.fill('R-2');
      await d.idle(500);
      await page.screenshot({ path: path.join(scratch, 'ux-b-step3-second.png') });
      /*
       * THE END OF THE FLOW (FLOW_END, src/scenes/sceneMap.ts). Step 3 exports the aligner itself
       * instead of handing back the workspace, so what used to be checked here - the plate with both
       * aligners as ordinary objects, the left panel live again, the done note pointing at the right
       * panel's Export STL - no longer happens, and that is not a gap: those were checks of the
       * hand-off, and the hand-off is what was removed. The workspace itself is untouched and the
       * x section still covers it in full, reached by Any model as before. What replaces them is the
       * export this step now does, and the fact that the step SURVIVES it.
       */
      await d.quiet();
      await d.idle(800);
      await page.screenshot({ path: path.join(scratch, 'ux-c-step3-end.png') });
      const finished = await d.props();
      check('x15 both aligners are on the plate with their supports while Step 3 is still up',
        (await objects()) === '2' && finished.units.length === 2 && finished.units.every((unit) => unit.supports && unit.dental), `objects ${await objects()}`);
      check('x16 both aligners carry their own label', finished.units[0].label === 'L-1' && finished.units[1].label === 'R-2', `labels ${finished.units.map((unit) => unit.label).join(', ')}`);

      // The step's own export: one file, the active aligner and its supports.
      const download = page.waitForEvent('download', { timeout: 600000 });
      await d.button(WAY_ON).click();
      const exported = path.join(scratch, 'step3-export.stl');
      await (await download).saveAs(exported);
      const { count } = stlVertexXs(readFileSync(exported));
      check(`x17 ${WAY_ON} at the end of Step 3 writes the aligner and its supports as one file`, count > 1000, `triangles ${count}`);
      /*
       * AND IT DOES NOT NAVIGATE. `runExport` reports a refusal (the model changed, the supports did
       * not build, the safety check could not judge) through the status line and returns the same way
       * it does on success, so a press that also moved the operator on would walk them away from a
       * file that was never written. The step staying up is the whole guard against that.
       */
      await d.idle(800);
      check('x18 the step stays up after the export, so a refused export can never strand the operator',
        /supports · 4 \/ 4/i.test((await page.locator('.edit-badge').textContent()) ?? ''), `badge "${((await page.locator('.edit-badge').textContent()) ?? '').trim().slice(0, 40)}"`);
      /*
       * THE HANDOVER, NOT THE STEP - the lesson this project already wrote down and I repeated.
       *
       * Export writes the file; Exit is the way out of the step. `exitCommands` strips the supports
       * and the dental policy of any aligner the flow has not FINISHED, and OK was the only thing
       * that ever finished one. With OK gone under FLOW_END, Export wrote a correct STL and Exit
       * then emptied the plate behind it. x15-x18 all passed, because not one of them pressed Exit
       * after Export. This check is that press.
       *
       * WHAT PROTECTS THE EXPORTED ALIGNER CHANGED ON 2026-11-18, and this check changed with it.
       * It used to be a REFUSAL: the export marked the unit finished and `exitCommands` then spared
       * it, so the press silently did nothing and both aligners came back whole. On the owner's
       * ruling a done mark informs and never blocks a redo - the model whose print failed is exactly
       * the one you need this press for - so the protection is now the QUESTION the press asks.
       * Cancel keeps everything; confirming takes the one being left and nothing else.
       */
      /*
       * SINCE 2026-11-29 THE PRESS IS THE DECK'S REMOVE, not the header Exit (gone from the dental screens, R7). The
       * guard is the same: a finished, exported aligner is not stripped unasked, and Remove supports takes the one
       * card it was pressed on and nothing else.
       */
      const leftId = finished.units[1].id;
      const builtCards = () => page.locator('[data-ui^="items-open-unit-"]', { hasText: /edit/i }).count();
      await page.locator('[data-ui="step-close"]').click();
      await page.waitForSelector('.items-page', { timeout: 20000 });
      // x18c, read here: the card x17 exported says so (Fable's P5b "STL exported"), and only that card.
      const exportedChip = (await page.locator(`[data-ui="items-exported-${leftId}"]`).innerText().catch(() => '')).trim();
      const exportedOthers = await page.locator('[data-ui^="items-exported-"]').count();
      await page.locator(`[data-ui="items-remove-${leftId}"]`).click();
      const asked = await page.locator('[data-ui="remove-ask-question"]').isVisible().catch(() => false);
      await page.locator('[data-ui="remove-ask-keep"]').click();
      await d.idle(800);
      const keptOnKeep = await builtCards();
      check('x18b Remove on an exported aligner asks first, and Keep keeps both aligners whole',
        asked && (await page.locator('.items-row').count()) === 2 && keptOnKeep === 2,
        `asked ${asked}, rows ${await page.locator('.items-row').count()}, built ${keptOnKeep}`);
      await page.locator(`[data-ui="items-remove-${leftId}"]`).click();
      await page.locator('[data-ui="remove-ask-supports"]').click();
      await d.idle(1200);
      const kept = await builtCards();
      // The card that must STAY built is named, not inferred: the stripped card may have no open key at all, and an
      // absent key read as '' passed a negative test vacuously (first run, 2026-11-29).
      const otherOpen = (await page.locator(`[data-ui="items-open-${finished.units[0].id}"]`).innerText().catch(() => '')).trim();
      check('x18b2 Remove supports strips only the aligner it was pressed on: the other is untouched',
        (await page.locator('.items-row').count()) === 2 && kept === 1 && /edit/i.test(otherOpen), `rows ${await page.locator('.items-row').count()}, built ${kept}, the other's key "${otherOpen}"`);
      // And the chip drops the moment the file changes: Remove supports replaced the unit, so it is no longer what was written.
      const exportedAfter = await page.locator(`[data-ui="items-exported-${leftId}"]`).count();
      check('x18c the card exported at Step 3 says "STL exported" on the deck, and the chip goes when the file changes',
        exportedChip === 'STL exported' && exportedOthers === 1 && exportedAfter === 0,
        `chip "${exportedChip}", chips on the deck ${exportedOthers}, after Remove supports ${exportedAfter}`);
      const [first, second] = finished.units;
      check('x19 the two aligners sit apart on the plate', Math.abs(first.pos[0] - second.pos[0]) > 20 || Math.abs(first.pos[2] - second.pos[2]) > 20, `centres ${first.pos.map((v) => v.toFixed(0))} / ${second.pos.map((v) => v.toFixed(0))}`);
    }

    // l. The dental flow against `dentalFixture` (DENTAL_WALK_FIXTURE, else the public reference) - a
    // separate section from `u`, which always runs the same flow on the public reference.
    if (runs('l')) {
      currentSection = 'l';
      // The Dental lane never checks a patient model into the repository: a named fixture is read in place
      // from wherever it already lives (see PUBLIC_ALIGNER at the top).
      await page.goto(url);
      await enterEditor(page);
      await d.button('Aligner Support Production').click();
      await page.setInputFiles('input[aria-label="Choose aligner file"]', dentalFixture);
      await page.waitForFunction(() => document.body.innerText.includes('Review the orientation'), null, { timeout: 180000 });
      await page.screenshot({ path: path.join(scratch, 'dental-orientation.png') });
      check('l0 Step 1 offers orientation and Next without premature Done',
        await d.button('Auto orientation').isVisible() && await d.button('Next').isVisible() && await d.button('Done', false).count() === 0);
      await d.button('Auto orientation').click();
      check('l1 automatic orientation stays in Step 1', (await page.locator('.edit-badge').textContent()).toLowerCase().includes('print angle · 2 / 4'));
      await d.button('Next').click();
      await page.waitForFunction(() => document.body.innerText.includes('Support area · 3 / 4'), null, { timeout: 90000 });
      await d.idle(1000);
      const approved = await d.props();
      check('l2 dental area holds the two-contour face mask', approved.dentalKind === 'two-contour' && approved.dentalStamps === 0, `policy "${approved.dentalKind}", manual markers ${approved.dentalStamps}`);
      await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 180000 });
      await page.screenshot({ path: path.join(scratch, 'dental-area.png') });
      check('l2b Step 2 offers paint and Next without premature Done',
        await d.button('Paint').isVisible() && await d.button('Erase').isVisible() && await d.button('Next').isVisible() && await d.button('Done', false).count() === 0);
      const baseline = await d.props();
      const waitForTuning = async (key, value) => {
        for (let attempt = 0; attempt < 300; attempt += 1) {
          const props = await d.props();
          if (props.dentalTuning?.[key] === value) return props;
          await d.idle(200);
        }
        throw new Error(`Dental ${key} did not update to ${value}`);
      };
      const stripWidth = page.locator('.dental-tuning label').filter({ hasText: 'Area width' }).locator('input');
      await stripWidth.focus();
      await stripWidth.press('ArrowRight');
      const widened = await waitForTuning('stripWidthMm', 0.6);
      check('l2c strip width updates the live painted face mask',
        widened.dentalFaces !== baseline.dentalFaces, `faces ${baseline.dentalFaces} -> ${widened.dentalFaces}`);
      const density = page.locator('.dental-tuning label').filter({ hasText: 'Support density' }).locator('input');
      await density.focus();
      await density.press('ArrowRight');
      const denser = await waitForTuning('density', 1.1);
      await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 180000 });
      check('l2d support density updates the live tip preview',
        denser.dentalContacts !== widened.dentalContacts,
        `candidate tips ${widened.dentalContacts} -> ${denser.dentalContacts}`);
      check('l2f Tree and Brace moved out of Step 2 (they are in Step 3)', (await page.getByText('Tree branches').count()) === 0);
      /*
       * The generic right panel is not SHOWN in the dental flow at all - the dental workspace is the scene
       * with its own dock and nothing else - so there is nothing left for it to contradict. This used to
       * read that panel's words, which meant waiting out a 30 s timeout on an element that is not there.
       * Absence is the stronger guarantee, so absence is what is checked.
       */
      const genericPanels = await page.locator('.panel.right').count();
      check('l2g the generic structure panel is not shown beside dental Step 2, so it cannot contradict it',
        genericPanels === 0, `right panels on screen ${genericPanels}`);
      const areaPosition = page.locator('.dental-tuning label').filter({ hasText: 'Area position' }).locator('input');
      await areaPosition.focus();
      await areaPosition.press('ArrowRight');
      const shifted = await waitForTuning('positionMm', 0.3);
      check('l2e area position moves the live permitted area',
        shifted.dentalFaces !== denser.dentalFaces,
        `faces ${denser.dentalFaces} -> ${shifted.dentalFaces}`);
      await d.button('Next').click();
      await page.waitForFunction(() => document.body.innerText.includes('Supports · 4 / 4'), null, { timeout: 240000 });
      await page.waitForFunction(() => /[1-9][\d,]* automatic/.test(document.querySelector('footer')?.innerText ?? '') && ![...document.querySelectorAll('button')].some((b) => /Generating dental supports/.test(b.innerText)), null, { timeout: 240000 });
      await d.quiet();
      await d.button(WAY_ON).waitFor({ state: 'visible', timeout: 300000 });
      await page.screenshot({ path: path.join(scratch, 'dental-generated.png') });
      /*
       * WAIT FOR THE MESH, not just for the button. The checks below are about the support mesh generation
       * produced, and the way-on button appears as the step settles - which is not the same moment the mesh
       * finishes filling. Read too early and the mesh object is there but EMPTY: no triangles, no
       * components, no rim coverage, which reads as a total failure of generation rather than as a race.
       *
       * If it never fills, the wait runs out and the note says so - that is the answer, not a workaround.
       */
      let placed = await d.props();
      for (let tries = 0; tries < 60 && !(placed.tris > 0); tries += 1) {
        await d.idle(1000);
        placed = await d.props();
      }
      if (!(placed.tris > 0)) note('l3 waited 60 s and the support mesh was still empty');
      const dentalSupports = await d.counts();
      check('l3 dental generation finishes a support mesh only after the approved-area stage',
        // The review gap shows the TUNING REACHED THE FINAL MESH: the checks above raised the support
        // density, so the gap must have tightened below the 8 mm it starts at. It used to be pinned to
        // exactly 8 / 1.1, an arithmetic constant true only for one particular run of slider nudges - and
        // the nudges before it have changed since (b3e now moves the density too), so the constant broke
        // while nothing about generation had.
        dentalSupports.auto > 0 && placed.dentalKind === 'two-contour' && placed.tris > 0 && placed.drawn > 0
          && placed.droppedDrawn === 0 && placed.dentalReviewGap > 0 && placed.dentalReviewGap < 8,
        `automatic ${dentalSupports.auto}, mesh triangles ${placed.tris}, drawn ${placed.drawn}, forbidden secondary landings dropped ${placed.dropped}, dropped still drawn ${placed.droppedDrawn}, tuned review gap ${placed.dentalReviewGap}`);
      /*
       * A CHECK THAT CANNOT READ ITS SUBJECT MUST FAIL, NOT THROW. This read the note with a bare
       * `innerText()`, which waits 30 s and then throws if the note is not on screen - and a throw here
       * abandons every check after it, so one missing sentence cost the whole rest of the walk. The review
       * notes also appear only once the review has finished, so it is given time to arrive first.
       */
      const rimNote = page.locator('.dental-side').getByText(/The supports leave gaps along the rim/).first();
      const rimShown = await rimNote.waitFor({ state: 'visible', timeout: 60000 }).then(() => true).catch(() => false);
      const rimWarning = rimShown ? await rimNote.innerText() : '(no rim gap note on screen)';
      /*
       * DISCLOSED WHEN THERE IS SOMETHING TO DISCLOSE. The app raises this note only when the build says
       * the rim NEEDS A LOOK (`dentalRimCoverage.needsReview`), which is right: a warning that appears
       * when nothing is wrong teaches the reader to ignore it. This check used to demand the note on every
       * run, so it failed the moment the tuning before it produced coverage good enough not to need one.
       *
       * Both halves are checked, because both are promises: say it when it matters, stay quiet when it
       * does not.
       */
      const needsReview = placed.dentalNeedsReview === true;
      check('l4 the final rim gap is disclosed when the build says the rim needs a look, and not otherwise',
        needsReview
          ? rimShown && /up to [\d.]+ mm on the outer edge and [\d.]+ mm at the opening/.test(rimWarning) && /Look along the rim/.test(rimWarning)
          : !rimShown,
        `needs review ${placed.dentalNeedsReview}, note "${rimWarning.replace(/\s+/g, ' ')}"`);
    }

    // s. The full-screen start (ST): task, aligner type, file; Back and Escape; drops; Any model.
    if (runs('s')) {
      currentSection = 's';
      const reference = dentalFixture ?? PUBLIC_ALIGNER;
      /*
       * ONE SELECTOR PER PAGE, each matching only that page. The old map had
       * `type: '.start-screen .choice-keys'`, which the DROP page also matches - both it and the
       * type step render a `.choice-keys` container - so a wait for the type screen was satisfied by
       * the page before it. That selector would have gone on passing after 7c removed the type
       * screen entirely, which is the opposite of what a check is for.
       */
      const onScreen = (which) => page.waitForSelector({ drop: '.start-task', items: '.items-page', file: '.start-screen .dental-drop' }[which], { timeout: 10000 });
      const unitsOnPlate = async () => Number((await page.locator('footer').innerText()).match(/(\d+) objects?/)?.[1] ?? -1);
      /*
       * BACK AT STEP 1 LEAVES VIA THE CASE now (E1b): the Items page comes up over the live session
       * rather than the Drop page, and the rows' own Back reaches Drop. Two checks below want to be
       * standing on Drop afterwards, so the pair of presses lives here instead of being spelled out
       * at each one. `s10` keeps its presses inline, because what it checks IS the Items page.
       */
      const backFromStepOneToDrop = async () => {
        await d.button('Back').click();
        await page.waitForSelector('.items-page', { timeout: 20000 });
        await page.locator('[data-ui="items-back"]').click();
        await onScreen('drop');
      };
      /** The footer count once the dropped file has been read onto the plate. */
      const plateHas = (n) => page.waitForFunction((count) => new RegExp(`(^|\\D)${count} objects?`).test(document.querySelector('footer')?.innerText ?? ''), n, { timeout: 60000 }).then(() => true, () => false);
      const dropOnStart = (name, content) => page.evaluate(({ fileName, text }) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([text], fileName));
        document.querySelector('.start-screen').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      }, { fileName: name, text: content });
      /*
       * Step 1 for a dropped CUBE - its only caller. A cube ALWAYS fails orientation, so Step 1 always ends in rim define
       * mode; "Print angle · 2 / 4" on the badge is only the moment between. Waiting for that moment timed out on
       * 2026-11-23 with the engine's test suite running beside the walk: `waitForFunction` polls per animation frame, a
       * loaded machine renders few of them, and the poll stepped OVER the badge into rim mode (the screenshot showed
       * "Define the rim"). Wait for the settled state - the rim mode's reason - or the badge, whichever the poll sees.
       */
      const atStep1 = (ms = 180000) => page.waitForFunction(() => document.querySelector('[data-ui="rim-why"]') !== null
        || (document.querySelector('.edit-badge')?.textContent ?? '').toLowerCase().includes('print angle · 2 / 4'), null, { timeout: ms });
      const supports = () => page.getByRole('button', { name: 'Aligner', exact: true });

      await page.goto(url);
      await onScreen('drop');
      /*
       * READ THE LABEL ELEMENT, not the button's whole text.
       *
       * `textContent` is used here rather than `innerText` on purpose - the theme sets a key's word in
       * caps, and this check is about the WORDS, not the painting. But a choice key holds its icon as an
       * inline SVG, and that SVG carries a `<style>` block: `textContent` scoops the CSS up with the word,
       * so the names came back as stylesheet rules with "Aligner" stuck on the end.
       *
       * `.choice-key-label` is the element that holds exactly the word (src/ui/ChoiceKey.tsx), so it is
       * read directly. "Open a saved project" is a plain button with no icon and is read as it always was.
       */
      const names = [
        ...await page.locator('.start-task .choice-key-label').allTextContents(),
        ...await page.locator('.start-task button:not(.choice-key)').allTextContents(),
      ].map((name) => name.trim());
      /*
       * THE DROP TARGET IS NOW ON THIS SCREEN, and it brought a key with it. The page is named `drop`
       * and until 2026-11-18 never used the word: the whole section was the target, announced only by
       * a 1px outline once a drag had already started. It has its own picker key, and that key IS the
       * primary - dropping is the ordinary way in (owner's ruling: *one destination*), so the screen
       * does have a main action now.
       *
       * What the original assertion was protecting still holds and is still asserted: the
       * CHOICES are drawn alike, none of them recommended over the others. `.choice-key` is excluded
       * from the primary count for exactly that reason.
       */
      check('s1 the app opens on the drop screen: a drop target, the four choices drawn alike, Open a saved project, and no workspace',
        names.join('|') === 'Aligner|Retainer|Denture|Any model|Choose STL files|Open a saved project'
        && (await page.locator('.start-task .choice-key.primary').count()) === 0
        && (await page.locator('[data-ui="start-drop"]').count()) === 1
        && (await page.locator('.workspace').count()) === 0, names.join('|'));
      check('u1a on the Drop page the header has no Undo, Redo, Hide models or Wireframe, the language switch stays, the heading is present, and the footer says what to do',
        (await page.locator('header').getByRole('button', { name: /^(Undo|Redo|Hide models|Wireframe)/ }).count()) === 0 && await page.locator('header').getByLabel('Language').isVisible() &&
        await page.getByRole('heading', { name: 'Drop your files here' }).isVisible() && (await page.locator('footer strong').innerText()) === 'Drop one or more files, or choose what to make.', await page.locator('footer strong').innerText());
      await supports().click();
      await onScreen('file');
      check('s2 Aligner goes straight to the file screen, full-screen with Back, and no type cards remain',
        (await page.locator('.start-screen .dental-drop').count()) === 1 && await d.button('Back').isVisible()
        && (await page.locator('.workspace').count()) === 0 && (await page.locator('.start-screen .choice-key').count()) === 0,
        `type cards ${await page.locator('.start-screen .choice-key').count()}`);

      // The screen's heading is ranged left inside a box that is centred - which only LOOKS centred while the
      // box is exactly as wide as its longest line. No CSS width does that to wrapped text, so the component
      // measures its own line boxes; this is what notices if that ever stops working. jsdom cannot see layout,
      // so it cannot be a unit test.
      {
        const fit = await page.evaluate(async () => {
          await document.fonts.ready;
          const heading = document.querySelector('.screen-heading');
          if (!heading) return null;
          const box = heading.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(heading);
          const widest = Math.max(0, ...[...range.getClientRects()].map((line) => line.width));
          return { box: Math.round(box.width), widest: Math.round(widest), offCentre: Math.abs((box.left + box.width / 2) - window.innerWidth / 2) };
        });
        check('s2b the screen heading is a box the width of its own longest line, centred',
          !!fit && Math.abs(fit.box - fit.widest) <= 2 && fit.offCentre <= 2,
          fit ? `box ${fit.box}px, longest line ${fit.widest}px, ${fit.offCentre.toFixed(1)}px off centre` : 'no heading');
      }
      await page.keyboard.press('Escape');
      await onScreen('drop');
      check('s3 Escape on the file screen is Back to the Drop page', await page.locator('.start-task').isVisible());
      await supports().click();
      await onScreen('file');
      await d.button('Back').click();
      await onScreen('drop');
      check('s4 Back on the file screen returns to the Drop page', await page.locator('.start-task').isVisible());
      await page.keyboard.press('Escape');
      check('s5 Escape on the Drop page does nothing', await page.locator('.start-task').isVisible());

      await supports().click();
      await onScreen('file');
      /*
       * The hint says the file can be DRAGGED here as well as chosen, which the old wording left out - so
       * the sentence this asked for no longer exists. It is matched on its lasting half rather than word
       * for word: that the file is checked and turned the right way up, and that dragging is offered.
       */
      const fileHint = await page.locator('.start-screen').innerText();
      check('s6 Aligner opens the file screen: the instruction, its hint, a file button and Back',
        await page.getByText('Place the aligner file here').isVisible()
          && /[Dd]rag an STL here/.test(fileHint) && /checked and turned the right way up/.test(fileHint)
          && await d.button('Choose STL file').isVisible() && await d.button('Back').isVisible(),
        fileHint.replace(/\s+/g, ' ').slice(0, 140));
      /*
       * THE TYPE SCREEN IS GONE (7c), so both ways off the file screen land on Drop. These two used to
       * assert a return to the type screen "which keeps the chosen type pressed" - a card that no
       * longer exists. There is no type to keep pressed now: it is derived by `defaultProfileId`.
       */
      await page.keyboard.press('Escape');
      await onScreen('drop');
      /*
       * NOT a `.choice-key` count: the Drop page has four of its own (Aligner, Retainer, Denture, Any model).
       * And NOT `.dental-drop` either, which is what this used to read - the Drop page now reuses that
       * class for its OWN drop target (one dashed panel style, drawn once), so the selector stopped
       * distinguishing the two screens and this check failed on a page that was perfectly correct.
       * `.dental-stage` is the file screen's own wrapper and nothing else uses it.
       */
      check('s7 Escape on the file screen returns to the Drop page, with no type screen in between',
        await page.locator('.start-task').isVisible() && (await page.locator('.start-screen .dental-stage').count()) === 0);
      await supports().click();
      await onScreen('file');
      await d.button('Back').click();
      await onScreen('drop');
      check('s8 Back on the file screen returns to the Drop page', await page.locator('.start-task').isVisible());

      /*
       * CHOOSING FIRST ONLY PRESELECTS (owner's ruling, 2026-11-18). This block waited for the Step 1
       * badge and hung the full 180 s on a page that was perfectly correct: the file screen is not a
       * second route into the editor any more, it is the SAME destination with the answer already
       * filled in. So the file lands on the deck, and the deck's own Start is what opens the flow.
       *
       * The preselect is asserted rather than assumed, because it is the whole of what that ruling
       * buys: the row arrives named, so `items-start` is there with nobody having answered anything
       * and the unanswered footer never appears. Drop the preselect and s9a fails while s9 still
       * passes - which is exactly the split that makes it worth two checks.
       */
      await supports().click();
      await onScreen('file');
      await page.setInputFiles('input[aria-label="Choose aligner file"]', reference);
      await onScreen('items');
      // The reference aligner is 374k triangles: detection is the long pole, not the render.
      await page.waitForFunction(() => document.querySelector('[data-ui="items-start"]') !== null, null, { timeout: 180000 });
      check('s9a the aligner chosen on the file screen lands on the case already named, with nothing left to answer',
        (await page.locator('.items-list li').count()) === 1 && (await page.locator('[data-ui="items-unanswered"]').count()) === 0);
      await page.locator('[data-ui="items-start"]').click();
      await page.waitForFunction(() => (document.querySelector('.edit-badge')?.textContent ?? '').toLowerCase().includes('print angle · 2 / 4') && document.body.innerText.toLowerCase().includes('review the orientation'), null, { timeout: 180000 });
      check('s9 and starting it reaches Step 1 with its type, in the editor', (await page.locator('.start-screen').count()) === 0 && (await page.locator('.workspace').count()) === 1 && await unitsOnPlate() === 1);
      // Back on the print angle opens Rim, the aligner's Step 1 (round 39; walk u5l0); Rim's own Back leaves for the files.
      await d.button('Back').click();
      await page.locator('[data-ui="rim-back"]').click();
      /*
       * BACK AT STEP 1 SHOWS THE CASE, not the Drop page (E1b). This check used to wait on
       * `.start-task` and timed out the moment that changed - which is the walk doing its job, but it
       * also cost the eight checks below it, so the wait is on the page that actually comes up.
       *
       * The aligner stays on the plate either way, and that half of the old check is the half worth
       * keeping: stepping out of a flow must never remove the model it was working on.
       */
      await page.waitForSelector('.items-page', { timeout: 20000 });
      check('s10 Back from Step 1 shows the case, and the aligner stays on the plate',
        (await page.locator('.items-list li').count()) === 1 && await unitsOnPlate() === 1 && (await page.locator('.workspace').count()) === 0);
      await page.locator('[data-ui="items-back"]').click();
      await onScreen('drop');
      await page.getByRole('button', { name: 'Any model', exact: true }).click();
      await page.waitForSelector('.workspace');
      check('s11 reaching the task screen removed nothing: Any model opens the editor with the aligner still on the plate', await unitsOnPlate() === 1 && (await page.locator('footer').innerText()).includes('1 object'));

      // Any model: the empty generic editor, unchanged.
      await page.goto(url);
      await onScreen('drop');
      await page.getByRole('button', { name: 'Any model', exact: true }).click();
      await page.waitForSelector('.workspace');
      check('s12 Any model opens the empty generic editor with its import control', await unitsOnPlate() === 0 && await page.locator('.panel.left .drop').isVisible() && await d.button('Aligner Support Production').isVisible());
      await page.setInputFiles('.drop input[type=file]', FIXTURE);
      await page.waitForFunction(() => document.body.innerText.includes('knot'), null, { timeout: 60000 });
      await page.locator('.panel.left').getByRole('button', { name: 'Delete', exact: false }).first().click();
      await page.waitForSelector('.start-task', { timeout: 10000 }).catch(() => {});
      check('s13 closing the last model returns to the task screen', (await page.locator('.start-task').count()) === 1);

      // Drops: an STL on the task screen is held, the type step follows, choosing the type goes straight to Step 1.
      await page.goto(url);
      await onScreen('drop');
      await dropOnStart('notes.txt', 'not a model');
      await d.idle(500);
      check('s14 a non-STL dropped on the task screen is refused and the screen stays', await page.locator('.start-task').isVisible() && /Unsupported|not supported|file type|STL/i.test(await d.status()), `status "${await d.status()}"`);
      /*
       * ONE STL DROPPED ON DROP LANDS ON THE DECK, AND NOTHING WAS GUESSED FOR IT.
       *
       * Three shapes in one day. It was: hold the file, show the type step, press a card, reach Step
       * 1. Then 7c removed the type step and `defaultProfileId('aligner')` silently supplied the
       * answer - which is the defect the owner found by looking at the screen, because a denture
       * dropped here was quietly called an aligner. Now the drop asks on the deck, per file.
       *
       * So the assertion is the opposite of what it was: the Start key must be ABSENT until someone
       * says what the file is. A guess restored anywhere upstream fails this line.
       */
      await dropOnStart('cube.stl', cubeStl());
      await onScreen('items');
      check('s15 an STL dropped on the Drop page lands on the case, with no type guessed for it',
        (await page.locator('.items-list li').count()) === 1 && (await page.locator('[data-ui="items-start"]').count()) === 0);
      await answerCase(page);
      await page.waitForFunction(() => document.querySelector('[data-ui="items-start"]') !== null, null, { timeout: 180000 });
      await page.locator('[data-ui="items-start"]').click();
      await atStep1();
      check('s16 and the answered aligner is on the plate, in Step 1', await plateHas(1));
      /*
       * WAIT FOR THE STEP BEFORE PRESSING ITS BACK. s16 arrives at Step 1 through a HELD file, so the
       * aligner is still being read when the check passes: the import is a blocking job and the step
       * panel is still mounting. Clicking Back into that races the re-render, and Playwright reports
       * exactly that - "element is not stable", then "element was detached from the DOM" - until it
       * gives up 30 s later.
       *
       * It is why s17 alone flaked (2 of 5 runs at one commit) while s18 and s19 never did: both of
       * those already wait on `atStep1()` before their Back. Measured, not guessed - and only after a
       * single-run comparison had me blaming an app change that turned out to be innocent.
       */
      /*
       * SETTLE THE DOCK BEFORE PRESSING ITS BACK. s16 drops a CUBE, which has no findable rim, so
       * orientation FAILS and rim define mode opens - asynchronously, after s16's check has already
       * passed. That swaps the whole dock under the Back click, and Playwright reports exactly that:
       * "element is not stable", then "element was detached from the DOM", until it gives up 30 s
       * later. s17 passed whenever it won the race and failed whenever it lost: 2 of 5 runs at one
       * commit.
       *
       * Two weaker settles were tried and both failed, which is worth recording because each looked
       * right. `atStep1()` + `d.quiet()` does not help: `quiet()` waits on the job list, and what
       * re-renders here is the dock. Waiting for "Step 1 OR rim mode" is worse - it matches the badge
       * BEFORE the mode opens, skips the Cancel, and then the mode removes Back entirely, so the
       * click fails with no element at all rather than an unstable one.
       *
       * A cube ALWAYS fails orientation, so rim mode always opens: wait FOR it, rather than for
       * whichever arrives first. Section `u` has the same helper (`leaveRimIfOpen`) for the same
       * reason; it is local to that block.
       */
      // Inherits `forSlowMachines`: a cube ALWAYS fails orientation, so this state always arrives.
      await page.waitForSelector('[data-ui="rim-why"]');
      // Rim is the aligner's Step 1 since round 39: its step arrow is the Back `backFromStepOneToDrop` presses.
      await d.quiet();
      await d.idle(300);
      await backFromStepOneToDrop();
      await page.getByRole('button', { name: 'Any model', exact: true }).click();
      await page.waitForSelector('.workspace');
      check('s17 stepping back out of Step 1 keeps the loaded file on the plate', await unitsOnPlate() === 1);
      /*
       * s18 used to drop on the TYPE screen and then press its card. That screen is gone (7c), so what
       * is left to prove is the pair the type screen used to sit between: a drop on the file screen
       * carries the answer already chosen there, and stepping back keeps the model on the plate (by
       * way of the case now, not straight to Drop - E1b).
       *
       * s9a proves the preselect through the PICKER; this proves it through a DROP, which is a
       * different branch of `dropAction` and the one that reads `options.chosen`. No `answerCase`
       * here on purpose: needing one would mean the drop lost the answer.
       */
      await page.goto(url);
      await supports().click();
      await onScreen('file');
      await dropOnStart('cube.stl', cubeStl());
      await onScreen('items');
      await page.waitForFunction(() => document.querySelector('[data-ui="items-start"]') !== null, null, { timeout: 180000 });
      await page.locator('[data-ui="items-start"]').click();
      await atStep1();
      check('s18 an STL dropped on the file screen enters Step 1 on the type chosen there',
        (await page.locator('.start-screen').count()) === 0);
      // The cube fails orientation and opens Rim, the aligner's Step 1: wait for it, so Back presses its step arrow.
      // Inherits `forSlowMachines`: a cube ALWAYS fails orientation, so this state always arrives.
      await page.waitForSelector('[data-ui="rim-why"]');
      // Rim is the aligner's Step 1 since round 39: its step arrow is the Back `backFromStepOneToDrop` presses.
      await d.quiet();
      await d.idle(300);
      await backFromStepOneToDrop();
      await supports().click();
      await onScreen('file');
      await dropOnStart('cube.stl', cubeStl());
      await onScreen('items');
      /*
       * AN IMPORT ADDS. It used to REPLACE - `useImportFiles` carried a `freshStart` that wiped the
       * plate when a drop arrived from the start screen, so a second file silently destroyed the
       * first and this check asserted the plate still held one. With one destination for every drop
       * (owner's ruling) a case is built up by dropping into it, and a wipe nobody asked for is the
       * data loss it always was. Two objects is the fix, and this line is what holds it.
       */
      check('s19 dropping again on the file screen adds to the case instead of replacing it', await plateHas(2));
      // The block ends standing on Drop with no flow open, so the checks after it start clean.
      await page.locator('[data-ui="items-back"]').click();
      await onScreen('drop');
    }
  } catch (error) {
    // The tab's death is reported ONCE, as itself, rather than as whichever control was unlucky.
    check('walk ran to the end', false, crashed ? `the browser tab CRASHED; the call that reported it was ${error.message}` : error.message);
    await page.screenshot({ path: path.join(scratch, 'walk-error.png') }).catch(() => {});
    note(`screenshot ${path.join(scratch, 'walk-error.png')}`);
  }
  try {
    await page.locator('footer').getByRole('button', { name: 'Terms' }).click();
    const dialog = page.locator('dialog.terms');
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    // Case-insensitive: innerText is the painted text and the theme sets the title in caps.
    check('j Terms opens the bundled terms in a dialog', /Terms of Use/i.test(await dialog.innerText()));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 5000 });
    check('j Escape closes the Terms dialog', true);
  } catch (error) {
    check('j Terms dialog', false, error.message);
  }
  // The detector proven to catch before its silence is believed (cia MD-04, sweep S20): an outside http and
  // websocket URL must be flagged, the dev server must not.
  check('h0 the outside-request detector flags an outside address and passes a local one',
    leavesMachine('https://example.com/a') && leavesMachine('wss://example.com/s') && !leavesMachine('http://127.0.0.1:5173/mixodental/') && !leavesMachine('ws://localhost:5173/'),
    'https / wss outside flagged, 127.0.0.1 / localhost passed');
  check('h no request leaves localhost', outside.length === 0, outside.length ? outside.slice(0, 3).join(' || ') : '0 external requests');
  check('h no console errors or warnings', errors.length === 0, errors.length ? errors.slice(0, 3).join(' || ') : '0 messages');
  // The section a crashed tab died in, for the resume below; undefined when the tab was alive at the end.
  return crashed ? currentSection : undefined;
}


// ---- locale walk ------------------------------------------------------------------------------
// WALK_LOCALES=en,ja,zh-Hant node scripts/walk.mjs: instead of the English walk, one short pass per
// language (generic Generate + Check on the knot, then the dental Steps 0-3 on the reference aligner
// + Check), driven by the translated labels read from src/locales, with screenshots named
// <lang>-<flow>-<step>.png in WALK_OUT. The full English walk stays the behaviour walk.

/** The translator of one language, read from src/locales/<lang>.ts (English text is the key). */
function translator(lang) {
  if (lang === 'en') return (key) => key;
  const source = readFileSync(path.join(ROOT, 'src', 'locales', `${lang}.ts`), 'utf8');
  const unquote = (text) => text.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');
  const table = new Map();
  /*
   * BOTH QUOTE STYLES. This matched only '...' entries, and the locale files hold 137 per language
   * written with "..." - 14% of the dictionary invisible to the walk. Because the lookup below
   * ends in `?? key`, a key it could not see came back as its own ENGLISH text, so a check
   * comparing the page against `tr(key)` compared Japanese against English and reported the APP
   * at fault. That is how t1 failed for ja and zh while passing for en: tr('Denture') returned
   * 'Denture'. The silent fallback is what let it survive unnoticed for so long.
   */
  for (const m of source.matchAll(/^ {2}(['"])((?:[^'"\\]|\\.)*)\1:\s*(['"])((?:[^'"\\]|\\.)*)\3,\s*$/gm)) table.set(unquote(m[2]), unquote(m[4]));
  return (key) => table.get(key) ?? key;
}

async function walkLocale(url, scratch, lang, dentalFixture) {
  const tr = translator(lang);
  const tag = (name) => `[${lang}] ${name}`;
  /*
   * A SCREENSHOT IS EVIDENCE, NOT AN ASSERTION, so it must not be able to fail this walk by itself.
   * Every `shot` below sits inside the one try/catch that wraps the whole journey, so a single timed
   * out picture was recorded as `FAIL [lang] locale walk` and abandoned the rest of the pass - which
   * is how a deploy was skipped on 2026-11-09 for a missing PNG. `forSlowMachines` is the first half
   * of that fix; this is the half that holds even when a screenshot fails for some other reason.
   *
   * NOT SWALLOWED. A WEDGED page also fails to screenshot, so every miss is named as it happens and
   * counted at the end of the pass, and the checks after it still have to pass on their own - which
   * is what would actually catch a wedged page, rather than the absence of a picture.
   */
  const missedShots = [];
  const shot = async (page, name) => {
    try {
      await page.screenshot({ path: path.join(scratch, `${lang}-${name}.png`) });
    } catch (error) {
      missedShots.push(name);
      note(`[${lang}] screenshot "${name}" missed: ${String(error.message).split('Call log')[0].replace(/\s+/g, ' ').trim()}`);
    }
  };
  const context = await browser.newContext({ viewport: VIEWPORT, acceptDownloads: true });
  await context.addInitScript((value) => { try { localStorage.setItem('mixodental.lang', value); } catch { /* storage off */ } }, lang);
  const page = await context.newPage();
  shotPage = page;
  forSlowMachines(page);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const button = (key) => page.getByRole('button', { name: tr(key), exact: true }).first();
  /*
   * PARTS, EACH TRANSLATED. The step badge is built from a translated name and an untranslated count, so
   * tr('Print angle · 2 / 4') found no dictionary entry and waited for English on a Japanese screen - the locale pass
   * died at Step 1 for every language but en, unseen because it is outside the gate (2026-11-29).
   */
  const badgeHas = (keys, ms = 20000) => page.waitForFunction((words) => words.every((word) => (document.querySelector('.edit-badge')?.textContent ?? '').toLowerCase().includes(word.toLowerCase())), [keys].flat().map(tr), { timeout: ms });
  const quiet = () => page.waitForFunction(() => !!document.querySelector('.job-activity')?.hidden, null, { timeout: 300000 });
  const idle = (ms) => page.evaluate((span) => new Promise((resolve) => setTimeout(resolve, span)), ms);
  try {
    // The full-screen start (ST): the three screens in the language, then Any model for the generic walk.
    await page.goto(url);
    await page.waitForSelector('.start-task');
    const labels = await page.locator('.start-task button').allInnerTexts();
    /*
     * THE KEYS AS THE TASK SCREEN ACTUALLY DRAWS THEM. This read 'Aligner supports' and listed three
     * keys; `StartScreen.tsx` draws `t('Aligner')` and there are FOUR buttons, Denture among them.
     * 'Aligner supports' is in no dictionary and in no component - it is a label from an older task
     * screen. So t1 failed for every language INCLUDING en, and the click under it looked for a
     * button that does not exist, which killed the locale pass at its second step.
     *
     * Nothing caught it because `walkLocale` runs only under WALK_LOCALES and `npm run walk` does
     * not set it: the locale pass is outside the gate. Worth remembering before trusting it.
     */
    // 'Choose STL files' leads since the drop zone got its own key; the locale pass missed it for the same reason as above.
    const KEYS = ['Choose STL files', 'Aligner', 'Retainer', 'Denture', 'Any model', 'Open a saved project'];
    const wanted = KEYS.map(tr);
    check(tag('t1 the Drop page is in the language'), labels.join('|') === wanted.join('|') && (lang === 'en' || !labels.some((label) => wanted.indexOf(label) >= 0 && KEYS.includes(label))),
      `drawn ${labels.join('|')} :: wanted ${wanted.join('|')}`);
    await shot(page, 'start-1-drop');
    // Aligner goes straight to the file screen: the type screen it used to pass through is gone (7c),
    // and with it t2's "Choose the aligner type" heading. The file screen's own heading is checked here.
    await button('Aligner').click();
    await page.waitForSelector('.start-screen .dental-drop');
    const backLabel = await page.locator('.start-back').getAttribute('aria-label');
    const heading = await page.locator('.dental-stage h2').innerText();
    check(tag('t2 the file screen is in the language, reached straight from Drop'),
      backLabel === tr('Back') && heading === tr('Place the aligner file here'), `${backLabel} / ${heading}`);
    await shot(page, 'start-3-file');
    const fileTexts = await page.locator('.dental-drop').innerText();
    check(tag('t3 the file screen is in the language'), fileTexts.includes(tr('Place the aligner file here')) && fileTexts.includes(tr('Drag an STL here, or choose one below. It is checked and turned the right way up automatically.')) && fileTexts.includes(tr('Choose STL file')), fileTexts.replace(/\s+/g, ' '));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.start-task');
    await button('Any model').click();
    await page.waitForSelector('.workspace');
    // Generic: knot -> Generate -> Check supports. The knot's island verdict is inconclusive (non-manifold tube).
    await page.setInputFiles('.drop input[type=file]', FIXTURE);
    await page.waitForFunction(() => document.body.innerText.includes('knot'), null, { timeout: 60000 });
    const htmlLang = await page.evaluate(() => document.documentElement.lang);
    check(tag('g0 the page is in the language'), htmlLang === lang && (lang === 'en' || (await button('Aligner Support Production').count()) > 0), `html lang ${htmlLang}`);
    await shot(page, 'generic-1-imported');
    await page.locator('.panel.left .primary').first().click();
    const countsText = tr('{auto} automatic, {manual} manual, {removed} removed');
    // Literal text between the numbers (the separators differ by language); the counts are digits.
    const generated = countsText.split(/\{(?:auto|manual|removed)\}/).map((part) => [...part].map((ch) => (/[A-Za-z0-9\s]/.test(ch) || ch.charCodeAt(0) > 127 ? ch : `\\${ch}`)).join('')).reduce((out, part, k) => out + (k === 0 ? '' : k === 1 ? '[1-9][\\d,]*' : '[\\d,]+') + part, '');
    await page.waitForFunction((source) => new RegExp(source).test(document.querySelector('footer')?.innerText ?? ''), generated, { timeout: 600000 });
    await quiet();
    await idle(800);
    await shot(page, 'generic-2-generated');
    await page.evaluate(() => { window.__statuses = []; new MutationObserver(() => { const text = document.querySelector('footer strong')?.innerText ?? ''; if (text && window.__statuses.at(-1) !== text) window.__statuses.push(text); }).observe(document.querySelector('footer'), { subtree: true, childList: true, characterData: true }); });
    // A Check pressed before the preview build lands says "did not finish" (never clean); press it again once the build is in.
    const unfinished = tr('The check did not finish for 1 object: run it again.');
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await button('Check for unsupported spots').click();
      await idle(1500);
      await quiet();
      await idle(500);
      if ((await page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '')) !== unfinished) break;
      note(`[${lang}] Check pressed before the build landed: "${unfinished}", pressing again`);
      await idle(3000);
    }
    await page.waitForSelector('.problems li', { timeout: 300000 });
    await quiet();
    await idle(500);
    const rows = await page.locator('.problems li').evaluateAll((items) => items.map((li) => ({ text: li.innerText, buttons: li.querySelectorAll('button').length })));
    const unjudged = rows.find((row) => row.text.includes(tr('Could not judge islands on this mesh')));
    const status = await page.evaluate(() => document.querySelector('footer strong')?.innerText ?? '');
    check(tag('g1 Check lists "could not judge islands" for the knot, with no Show or Fix on it'), Boolean(unjudged) && unjudged.buttons === 0 && unjudged.text.includes(tr('This mesh has defects, such as edges shared by more than two faces, so no island is called supported. Repair the model, then check again.')), `rows ${rows.length}, first "${rows[0]?.text.replace(/\s+/g, ' ')}"`);
    const said = status.includes(tr('Islands could not be judged on 1 object.')) || status.includes(tr('Islands could not be judged on 1 object: see Check supports.'));
    check(tag('g2 the status line never says clean while islands are unjudged'), status !== tr('No unsupported spots found.') && said, `status "${status}"`);
    await page.locator('.problems li').last().scrollIntoViewIfNeeded();
    await shot(page, 'generic-3-problem-list');
    note(`[${lang}] statuses after Check: ${JSON.stringify(await page.evaluate(() => window.__statuses))}`);
    note(`[${lang}] problem rows: ${JSON.stringify(rows.map((row) => row.text.replace(/\s+/g, ' ')))}`);

    // Dental: Step 1 -> 3 on the reference aligner, then Check.
    const reference = dentalFixture ?? PUBLIC_ALIGNER;
    await page.goto(url);
    await button('Any model').click();
    await page.waitForSelector('.workspace');
    await button('Aligner Support Production').click();
    await badgeHas(['Print angle', '2 / 4']);
    await shot(page, 'dental-step1');
    await page.setInputFiles(`input[aria-label="${tr('Choose aligner file')}"]`, reference);
    await badgeHas('Review the orientation. Turn the aligner with Free transform if needed.', 180000);
    await page.waitForSelector('.print-angle [data-ui="tilt-dial"]', { timeout: 120000 });
    const angle = await page.locator('.print-angle [data-ui="tilt-dial-value"]').textContent();
    const range = await page.locator('.print-angle .orient-range').textContent();
    const rangeLead = tr('Stable {a}–{b}°').split('{a}')[0];
    check(tag('d0 Step 1 shows the print angle and its stable band in the language'),
      angle.includes('44.5') && range.startsWith(rangeLead) && (lang === 'en' || !range.includes('Stable')), `"${angle}" / "${range}"`);
    await shot(page, 'dental-step1-print-angle');
    await button('Next').click();
    await badgeHas(['Support area', '3 / 4'], 180000);
    /*
     * `previewReady` WAITS ON THE NAMED TIP COUNT. This line was the unfixed copy of the mistake that
     * function already documents: it waited for any digit inside an `.edit-note`, which worked only
     * while the count sat in a sentence there. The count became a readout of its own, the notes were
     * left holding no digits, and this waited out its full 240 s - in every language, every run,
     * because the locale pass is outside `npm run walk`.
     */
    await previewReady(page);
    await idle(800);
    await shot(page, 'dental-step2');
    // B3: the four tools and the up-facing warning in the language.
    {
      const tools = page.locator('.dental-brush').getByRole('group', { name: tr('Dental area tools') });
      const names = await tools.getByRole('button').allInnerTexts();
      /*
       * THE ORDER IS THE APP'S: `AREA_TOOLS` in DentalBar.tsx is ['select','paint','erase','add'],
       * and Select leads because it is the tool a step opens on. This listed Paint first - the order
       * before Select was added - so it compared four correct Japanese labels against four correct
       * Japanese labels in the wrong sequence and called the app wrong. Both sides are reported now.
       */
      const wantedTools = ['Select', 'Paint', 'Erase', 'Add'].map(tr);
      check(tag('b1 Step 2 offers the four tools in the language'), names.join('|') === wantedTools.join('|'),
        `drawn ${names.join('|')} :: wanted ${wantedTools.join('|')}`);
      await page.keyboard.press('a');
      const english = 'This spot faces up, so a tip here may not hold.';
      const facesUp = tr(english);
      const up = await addOnUpFacingSpot(page, facesUp);
      check(tag('b2 the up-facing warning is in the language'), up.found && up.added && (lang === 'en' || facesUp !== english), `${up.status} (${up.tried.join(' ')})`);
      await shot(page, 'dental-step2-add');
      await previewReady(page);
    }
    await button('Next').click();
    await badgeHas(['Supports', '4 / 4'], 240000);
    await page.waitForFunction((ok) => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim().toLowerCase() === ok.toLowerCase()); return b && !b.disabled; }, tr(WAY_ON), { timeout: 300000 });
    await quiet();
    await idle(800);
    await shot(page, 'dental-step3');
    // NOT scoped to `.dental-side`: the button is not inside it, so this waited out its 30 s on a
    // locator that can never resolve. The unscoped `button()` helper is what the generic pass above
    // already uses for the same control, and `d.button(...)` is what section `u` uses in English.
    /*
     * ONE MISSING CONTROL IS ITS OWN FAILURE, NOT THE PASS'S - the same rule the import drop loop
     * follows. This was a bare `.click()`, so when the button did not resolve the 30 s timeout threw
     * out of the whole locale pass and every check after it was never reached. Now the absence is
     * reported as one result and the pass carries on, which is what makes the rest of the language
     * coverage worth running at all.
     *
     * It does not resolve here while English section `x` clicks the same label happily, so Step 3's
     * side panel is reaching a different state in this pass. That is a real gap and it is recorded as
     * one rather than hidden behind a thrown timeout.
     */
    /*
     * OPEN THE REVIEW DETAILS FIRST. Step 3's Problems section lives inside the review summary's
     * collapsible, so the check control is not in the DOM until `Details` is pressed - which is why
     * the button list this reported held `詳細` and no check button at all. English section `x`
     * reaches it only because its longer sequence has already opened the panel.
     *
     * Pressed by `data-ui`, not by its word: the toggle's label flips between Details and Hide
     * details, so matching on text would depend on which state it happened to be in.
     */
    const reviewDetails = page.locator('[data-ui="aligner-review-details-toggle"]');
    if ((await reviewDetails.count()) > 0 && (await reviewDetails.getAttribute('aria-expanded')) === 'false') {
      await reviewDetails.click();
      await idle(300);
    }
    const checkSpots = button('Check for unsupported spots');
    const hasCheckSpots = (await checkSpots.count()) > 0;
    check(tag('d0b Step 3 offers the unsupported-spots check'), hasCheckSpots,
      hasCheckSpots ? 'present'
        : `not found. Step 3 buttons: ${JSON.stringify(await page.locator('button').allInnerTexts())}`);
    if (hasCheckSpots) await checkSpots.click();
    const none = tr('No problems listed. Press Check supports to look for islands and overhangs.');
    await idle(1500);
    await quiet();
    await page.waitForFunction((word) => document.querySelector('.dental-side .problems li') || document.querySelector('.dental-side')?.innerText.includes(word), none, { timeout: 120000 }).catch(() => {});
    await idle(800);
    const side = await page.locator('.dental-side').innerText();
    const listed = await page.locator('.dental-side .problems li').evaluateAll((items) => items.map((li) => li.innerText.replace(/\s+/g, ' ')));
    if (hasCheckSpots) {
      check(tag('d1 Step 3 Check ends in the problem list (rows) or the translated empty note'), listed.length > 0 || side.includes(none), `rows ${JSON.stringify(listed)}`);
    }
    const badge = (await page.locator('.edit-badge').textContent()).replace(/\s+/g, ' ');
    check(tag('d2 Step 3 badge is in the language'), lang === 'en' ? badge.includes('Supports ·') : !badge.includes('Supports ·'), badge);
    await page.locator('.dental-side .problems li').last().scrollIntoViewIfNeeded().catch(() => {});
    note(`[${lang}] dental island verdict: ${JSON.stringify((await page.evaluate(readProps)).islands)}`);
    await shot(page, 'dental-step3-problems');
  } catch (error) {
    check(tag('locale walk'), false, error.message);
    await shot(page, 'error');
  }
  check(tag('h no console errors or warnings'), errors.length === 0, errors.length ? errors.slice(0, 3).join(' || ') : '0 messages');
  // Said once more at the end, so a miss is not lost in the scroll - and never as a FAIL (see `shot`).
  if (missedShots.length) note(`[${lang}] ${missedShots.length} screenshot(s) missed: ${missedShots.join(', ')} - evidence only, every check above still had to pass`);
  await context.close();
}

// WALK_OUT: where a run leaves its screenshots and files for review; ordinary passing runs remove them.
const scratch = LOCALES && process.env.WALK_OUT ? (mkdirSync(path.resolve(process.env.WALK_OUT), { recursive: true }), path.resolve(process.env.WALK_OUT)) : process.env.WALK_OUT ? (mkdirSync(path.resolve(process.env.WALK_OUT), { recursive: true }), mkdtempSync(path.join(path.resolve(process.env.WALK_OUT), 'run-'))) : mkdtempSync(path.join(tmpdir(), 'mixo-walk-'));
async function stopAll() {
  await browser?.close().catch(() => {});
  stopVite(vite);
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { stopAll().finally(() => process.exit(130)); });
}
try {
  const port = await freePort(FIRST_PORT);
  vite = startVite(port);
  // The switch is read from the address on every load (`src/ui/renderer.ts`), deliberately not
  // remembered, so carrying it on the base URL is what makes every `page.goto(url)` land in the
  // same view.
  const url = `http://127.0.0.1:${port}/mixodental/${RENDERER === 'babylon' ? '?renderer=babylon' : ''}`;
  await waitFor(url, vite);
  console.log(`walk on ${url}${RENDERER === 'three' ? '' : ` [renderer: ${RENDERER}]`}`);
  const dentalFixture = process.env.DENTAL_WALK_FIXTURE ?? PUBLIC_ALIGNER;
  if (dentalFixture) console.log(`dental fixture: ${path.relative(ROOT, dentalFixture)}`);
  if (LOCALES) {
    browser = await launch();
    for (const lang of LOCALES.split(',').map((item) => item.trim()).filter(Boolean)) await walkLocale(url, scratch, lang, dentalFixture);
  } else {
    /*
     * A CRASHED TAB LOSES THE REST OF THE RUN, AND IT USED TO LOSE ALL OF IT.
     *
     * The renderer dies in section `a` on this machine (W-17): Chromium's GPU command buffer goes
     * invalid under SwiftShader - `GPU state invalid after WaitForGetOffsetInRange` - and takes the
     * page with it. It is not the app and it is not this repo: it reproduces at 48b062d with that
     * commit's own walk.mjs, on two different Chromium builds, with the JS heap at 36 MB of 3586 and
     * the browser's biggest process at 719 MB. `--in-process-gpu` and `--disable-gpu-watchdog` did
     * not help, so the cause is not yet known and is NOT guessed at here.
     *
     * What IS fixed is the gate's response. One dead tab used to take 170 checks with it, so a crash
     * in the FIRST section hid every other answer the walk had. The run now reopens a browser, gives
     * the dead section ONE retry (skipping it outright would lose its coverage on every run on this
     * machine), and then carries on from the next one, as often as it must.
     *
     * IT NEVER TURNS THE RUN GREEN. The crash is already a FAIL in `results`, so the exit code stays
     * 1 and the summary says the run was resumed and which section is unfinished. Recovering the
     * COVERAGE is the point; recovering the VERDICT would be the bug this doctrine exists to catch.
     */
    let died = await walk(url, scratch, dentalFixture);
    /** Sections already given their one retry, so a section that always crashes cannot loop. */
    const retried = new Set();
    while (died) {
      const rest = SECTION_ORDER.slice(SECTION_ORDER.indexOf(died) + 1).filter((section) => ONLY.size === 0 || ONLY.has(section));
      // ONE retry of the dead section in a fresh browser, because skipping it loses its coverage on
      // every run; twice in a row and it is unfinished, which the summary then says.
      const retry = !retried.has(died);
      retried.add(died);
      if (!retry) resumed.push(died);
      const next = retry ? [died, ...rest] : rest;
      note(retry ? `section ${died} lost its tab; retrying it once in a fresh browser, then ${rest.join(',') || 'the end'}`
        : `section ${died} lost its tab twice; it is unfinished, resuming ${rest.join(',') || 'the end'}`);
      if (next.length === 0) break;
      await browser?.close().catch(() => {});
      active = new Set(next);
      died = await walk(url, scratch, dentalFixture);
    }
  }
} catch (error) {
  check('walk setup', false, error.message);
} finally {
  await stopAll();
}
const failed = results.filter((r) => !r.ok).length;
if (failed === 0 && !process.env.WALK_OUT && !LOCALES) rmSync(scratch, { recursive: true, force: true });
// A filtered run never says ALL PASS: it covered part of the walk, and the line has to say so.
const scope = ONLY.size === 0 ? '' : ` [only ${[...ONLY].join(',')}]`;
// Named whenever it is not the default, so a Babylon receipt can never be read as the three.js gate.
const renderer = RENDERER === 'three' ? '' : ` [renderer: ${RENDERER}]`;
// A probe name nothing recognised: say so, and never let the run read as green (see `probesAsked`).
const unknownProbes = [...PROBES].filter((name) => !probesAsked.has(name));
if (unknownProbes.length) {
  check(`no such probe ${unknownProbes.map((name) => `'${name}'`).join(', ')}`, false,
    `names this run offered: ${[...probesAsked].sort().join(', ') || 'none - no section with probes ran'}`);
}
/*
 * THE NUMBER OF CHECKS IS PART OF THE RESULT, NOT A FOOTNOTE TO IT.
 *
 * `ALL PASS` says nothing about coverage. A walk that lost half its checks to a refactor, a bad
 * merge or an early `return` reports `ALL PASS` exactly as happily as a complete one — and on a
 * file this size that is the likeliest way it breaks. This repo has already shipped once under a
 * receipt that read PASS while the thing it was meant to prove had not run.
 *
 * So a complete run asserts the number of checks it is supposed to produce. This guard is also the
 * precondition for ever splitting this file (`docs/size-debt.md`): a move that drops a check would
 * otherwise still say ALL PASS, and the split would hide the very thing it must not.
 *
 * WHEN YOU ADD OR REMOVE A CHECK ON PURPOSE, change this number in the same commit and say why in
 * the message. That is the entire maintenance cost, and it buys the one guarantee this file cannot
 * otherwise give: that it still runs everything it used to.
 *
 * It applies only to a COMPLETE run. `--only`, `--probes`, `--locales` and a crash resume each walk
 * less by design, and each already says so in the verdict line.
 */
const EXPECTED_CHECKS = 237;   // 237 on 2026-12-05 with m12j, the four stage marks measured on a 176px card in three languages (UX sweep A6); 236 on 2026-12-05 with a4s, a moved support said only once its build lands (cia MD-07); 235 on 2026-12-03 with a4w, a tip drag that goes out and comes back not selecting it (Codex review, round 42); 234 on 2026-12-03 with e0 (the mode opens on Select), e1 (a right-click removes nothing), and a4k, a4c and a4o (a tip dragged without selecting it first: a click stays a click, off the model cancels, empty space still orbits) - round 42 steps 3 and 4; 229 on 2026-12-03 with x8c, a hand-added support the build left out listed in Edit supports and removed (round 42 step 2); 228 on 2026-12-03 with u5l0, Back on the print angle opening Rim as Step 1 (round 39); 227 on 2026-12-02 with m12i, a card's stages one group of four with Rim first (round 38); 226 with m12h, a card showing only its highlighted Auto-gen and the ID label typed on it, and x8b, a hand-added support said only once its build lands (owner's review); 224 on 2026-12-01 with a12p, the Lay flat face shown before the turn (round 33, A); 223 with m14, a refused aligner cleaned and read (round 33); 222 with m13c, a type picked on a supported Any model card asking first; 221 on 2026-11-30 with m13 (m13b, Set all -> Any model, came and went with Set all itself the same day), an Any model card laid flat and supported by its Auto-gen; 220 with a12 and a13, Lay flat on a slab and its refusal on the knot ("Any model", round 23); 218 on 2026-11-30 with m12b2, Detect again pressed inside the Edit rim detour (was registry-only); 217 on 2026-11-29 with u5c2, u5c3 and u9b3, Snap rim refused on a cube and taking the detected loop on a real aligner; 214 with u9b2, Detect again running on the detected rim; 188 until 2026-11-14, when g and g-pre retired to mixo-geocore editing/strokeQueue.test.ts; 187 on 2026-11-17 with u5m, the bench's way back to the case; 190 on 2026-11-18 with m11b, the deck's purpose question; 191 with s9a, the preselect; 188 when the deck's tool rail left and m4d became one measured check in place of m4d/m4e/m9/m10; 190 on 2026-11-18 with m12 and m12b, the deck's auto-gen queue end to end; 191 on 2026-11-19 with x0p, the editor-versus-auto-gen parity comparison; 195 on 2026-11-19 with u5p and u5q, an area made BY HAND carried through to Step 3 - the one dental path no walk had ever reached - plus the two-check hole in u8's own skip, which `note` printed and nothing counted; 197 with a4m and a4n, the support-tip drag (build-order item 7), which no unit test and no preview pane can see; 199 with u5r and u5s, Escape abandoning an anchor drag - the shared `viewport/dragSession.ts` rule, whose failure is that the key reaches App.tsx instead and steps the operator out of the mode mid-drag; 200 on 2026-11-21 with u5t, the step card's close - the only way to the files inside a dental step once the header key went; 201 on 2026-11-21 with h0, the outside-request detector shown to catch before its silence is believed (cia MD-04); 202 on 2026-11-28 with m4l (m4e is a retired id); 203 with m12c, Edit saying what Done and Discard changes did to the work, and doing it; 204 with m12d, the deck taking a drop after Done (UX sweep D1); 205 with f0, the Step 1 note above the canvas (A1); 206 with u10r, a file left at Step 2 reopening there (D3); 207 with m12e, Remove on a built card asking (P5a); 208 with m12f, the "Not saved" chip (P5b), the live card and the enlarge view actually on screen - a canvas clipped below its hidden still had hidden both for ten days; 209 on 2026-11-29 with f3b, a hand-chosen print angle kept through a reopen (D6); 210 with f3a, a file started from the bench keeping its type on the deck (A12); 211 with x18c, the deck's "STL exported" chip (P5b); 212 with f3c, a hand angle kept through a FRESH scan (D6's real path); 213 with m12g, a FAILED Auto-gen run giving its area back (D5 / R7), on the per-job lever `__faultJobKind`
const complete = ONLY.size === 0 && PROBES.size === 0 && !LOCALES && resumed.length === 0;
if (complete && results.length + skippedByDesign !== EXPECTED_CHECKS) {
  check('walk check count', false,
    `${results.length} checks ran and ${skippedByDesign} were skipped by design,`
    + ` which is ${results.length + skippedByDesign} of the ${EXPECTED_CHECKS} expected.`
    + ' A complete walk must still account for every check it used to.'
    + ' If you added or removed one on purpose, update EXPECTED_CHECKS in the same commit.');
}
const failedNow = results.filter((r) => !r.ok).length;
const verdict = failedNow > 0 ? `${failedNow} FAIL` : ONLY.size === 0 ? 'ALL PASS' : 'SOME PASS';
// A resumed run names the sections it could not finish, so its check count can never read as full coverage.
const after = resumed.length ? ` [the tab crashed in ${resumed.join(',')}; ${resumed.length === 1 ? 'that section is' : 'those sections are'} unfinished, the rest ran in a fresh browser]` : '';
console.log(`${verdict} (${results.length} checks, ${Math.round((Date.now() - started) / 1000)} s)${scope}${renderer}${after}`);
process.exit(failedNow === 0 ? 0 : 1);
