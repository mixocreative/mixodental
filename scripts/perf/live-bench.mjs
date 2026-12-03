// Live-update bench (E1): how long a Step 2 or Step 3 change takes to reach the preview on the
// reference aligner, in headless Chromium against the dev server, and which worker jobs it ran.
// Run: node scripts/perf/live-bench.mjs [runs]
// It also times Step 1's print-angle search in the browser (the worker's dental-tilt-scan job, F) and
// records it as `tiltScanMs` in scripts/perf/perf-current.json (the other keys are kept).
//
// Method: every worker `run` message the page posts and every `done`/`error` reply is timestamped
// by a Worker wrapper (init script). A change starts the clock at the key press or click; it ends
// at the last worker reply once no job has been in flight for 600 ms (the preview debounces are
// inside the measured time). Each change runs `runs` times (default 3; it alternates direction);
// the median is reported with every sample and the jobs one change posted.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNS = Number(process.argv[2] ?? 3);
const REFERENCE = path.join(ROOT, 'docs', 'dental-reference', 'reference-aligner.stl');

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

function chromiumPath() {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH ?? (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright') : path.join(homedir(), '.cache/ms-playwright'));
  if (!existsSync(base)) return undefined;
  const exe = process.platform === 'win32' ? 'chrome-win64/chrome.exe' : 'chrome-linux/chrome';
  return readdirSync(base).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])).map((name) => path.join(base, name, exe)).find(existsSync);
}

/** Page script: timestamps of every worker job posted and answered. */
function recordJobs() {
  const Real = window.Worker;
  window.__jobs = [];
  window.Worker = class extends Real {
    constructor(url, options) {
      super(url, options);
      const worker = String(url).match(/(\w+Worker)/)?.[1] ?? 'worker';
      const open = new Map();
      this.addEventListener('message', (event) => {
        const data = event.data;
        if (!data || (data.type !== 'done' && data.type !== 'error')) return;
        const job = open.get(data.id);
        if (job) { job.end = performance.now(); open.delete(data.id); }
      });
      const post = this.postMessage.bind(this);
      this.postMessage = (message, transfer) => {
        if (message?.type === 'run') {
          const job = { worker, kind: message.payload?.kind ?? '?', start: performance.now() };
          open.set(message.id, job);
          window.__jobs.push(job);
        }
        return post(message, transfer);
      };
      const terminate = this.terminate.bind(this);
      this.terminate = () => { for (const job of open.values()) job.end = job.end ?? -1; open.clear(); return terminate(); };
    }
  };
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

async function main() {
  const port = await freePort(5320);
  const url = `http://127.0.0.1:${port}/`;
  const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; ; i += 1) {
      try { if ((await fetch(url)).ok) break; } catch { /* not up yet */ }
      if (i > 120) throw new Error('Vite did not serve');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
    browser = await chromium.launch({ headless: true, args }).catch(() => chromium.launch({ headless: true, args, executablePath: chromiumPath() }));
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(() => { try { localStorage.setItem('mixodental.lang', 'en'); } catch { /* storage off */ } });
    await context.addInitScript(recordJobs);
    const page = await context.newPage();
    if (process.env.E1_LOG) page.on('console', (m) => { if (m.text().startsWith('[E1]')) console.log(m.text()); });
    const button = (name) => page.getByRole('button', { name, exact: true }).first();
    const stepTo = (word, ms = 240000) => page.waitForFunction((w) => document.querySelector('.edit-badge')?.innerText.includes(w), word, { timeout: ms });
    const now = () => page.evaluate(() => performance.now());
    /** Waits until no job is open for 600 ms after `t0`; returns the time to the last reply and the jobs posted. */
    const settled = async (t0) => {
      for (;;) {
        await page.waitForTimeout(150);
        const state = await page.evaluate((from) => {
          const jobs = window.__jobs.filter((job) => job.start >= from);
          const open = jobs.some((job) => job.end === undefined);
          const last = Math.max(from, ...jobs.map((job) => job.end ?? 0));
          return { open, last, now: performance.now(), jobs: jobs.map((job) => `${job.worker.replace('Worker', '')}:${job.kind}${job.end === -1 ? '(cut)' : ''}`) };
        }, t0);
        if (!state.open && state.jobs.length > 0 && state.now - state.last > 600) {
          const building = await page.evaluate(() => !!document.querySelector('footer .building') || !document.querySelector('.job-activity')?.hidden);
          if (!building) return { ms: Math.round(state.last - t0), jobs: state.jobs };
        }
      }
    };
    const measure = async (label, act) => {
      const samples = [];
      let jobs;
      for (let run = 0; run < RUNS; run += 1) {
        const t0 = await now();
        await act(run);
        const result = await settled(t0);
        samples.push(result.ms);
        jobs = result.jobs;
      }
      const row = { change: label, medianMs: median(samples), samplesMs: samples, jobsPerChange: jobs };
      console.log(JSON.stringify(row));
      return row;
    };

    /*
     * THE FLOW AS IT IS NOW (2026-12-03): the bench walked "Step 0" and "1 / 3" until then and had not run since the
     * type card left - so it is entered the way the walk enters it (`enterEditor`, toStep3): Any model to the bench,
     * the dental key, then the four numbered steps, the file opening on the print angle (2 / 4).
     */
    await page.goto(url);
    await button('Any model').click();
    await page.waitForSelector('.workspace');
    await button('Aligner Support Production').click();
    await stepTo('Print angle · 2 / 4');
    await page.setInputFiles('input[aria-label="Choose aligner file"]', REFERENCE);
    await stepTo('Review the orientation');
    // The print-angle scan has answered and Next is on (the old `.print-angle .edit-hint` left with the angle redesign).
    await page.waitForFunction(() => window.__jobs.some((job) => job.kind === 'dental-tilt-scan' && job.end > 0)
      && [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Next' && !b.disabled), null, { timeout: 240000 });
    const scanJob = await page.evaluate(() => window.__jobs.find((job) => job.kind === 'dental-tilt-scan' && job.end > 0));
    const tiltScanMs = scanJob ? Math.round(scanJob.end - scanJob.start) : undefined;
    console.log(JSON.stringify({ change: 'step1 print-angle scan (worker job)', tiltScanMs }));
    if (tiltScanMs !== undefined) {
      const file = path.join(ROOT, 'scripts', 'perf', 'perf-current.json');
      const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      writeFileSync(file, JSON.stringify({ ...current, tiltScanMs, tiltScanMethod: 'headless Chromium (swiftshader), vite dev server, reference aligner: the analysis worker\'s dental-tilt-scan job, post to reply (scripts/perf/live-bench.mjs)' }, null, 2) + '\n');
    }
    await button('Next').click();
    await stepTo('Support area · 3 / 4');
    await page.waitForFunction(() => Number(document.querySelector('[data-ui="dental-tip-count"] .num')?.textContent ?? 0) > 0, null, { timeout: 240000 });
    await settled(0);

    const rows = [];
    const tuning = (name) => page.locator('.dental-tuning label').filter({ hasText: name }).locator('input');
    rows.push(await measure('step2 Area width (one key press)', async (run) => {
      await tuning('Area width').focus();
      await tuning('Area width').press(run % 2 ? 'ArrowLeft' : 'ArrowRight');
    }));

    await button('Next').click();
    await stepTo('Supports · 4 / 4');
    await page.waitForFunction(() => !document.querySelector('footer .building') && document.querySelector('.job-activity')?.hidden !== false, null, { timeout: 300000 });
    await settled(0);

    /*
     * ADDING ONE SUPPORT BY HAND (owner, 2026-12-02: "adding support was very slow, user may think it is not responding
     * and click more and more"). Two rows: one click with nothing else running, and three clicks a second apart - the
     * owner's "more and more". The second is the one that matters: `meshClient` cuts a build that has run 800 ms when a
     * newer one arrives, which restarts the worker and throws its session caches away, so a burst may cost far more than
     * three single adds. `(cut)` in jobsPerChange is a build that was cut. Points are found, not assumed: a click that
     * adds nothing (off the model) moves on to the next spot, untimed.
     */
    const manualCount = async () => Number((await page.locator('footer').innerText()).match(/([\d,]+) manual/)?.[1]?.replace(/,/g, '') ?? -1);
    // The edit tools sit behind the step's folded Adjust (it remembers its state, hence the check).
    const adjust = page.locator('[data-ui="aligner-adjust-title"]');
    if ((await adjust.getAttribute('aria-expanded')) === 'false') await adjust.click();
    // The Add tool by its stable name (round 42: four tools, Add / Remove / Select / Drag over).
    await page.locator('[data-ui="edit-tool-add"]:visible').first().click();
    const box = await page.locator('canvas').first().boundingBox();
    const spots = Array.from({ length: 12 }, (_, i) => 0.08 + i * 0.04).flatMap((x) => Array.from({ length: 8 }, (_, j) => [x, 0.36 + j * 0.04]));
    const hits = [];
    const singles = [];
    let oneJobs;
    for (const [fx, fy] of spots) {
      if (singles.length >= RUNS) break;
      const before = await manualCount();
      const t0 = await now();
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await page.waitForTimeout(400);
      if ((await manualCount()) <= before) continue;
      hits.push([fx, fy]);
      const result = await settled(t0);
      singles.push(result.ms);
      oneJobs = result.jobs;
    }
    const oneRow = { change: 'step4 Add one support (one click, nothing else running)', medianMs: singles.length ? median(singles) : null, samplesMs: singles, jobsPerChange: oneJobs };
    console.log(JSON.stringify(oneRow));
    rows.push(oneRow);
    if (hits.length > 0) {
      const t0 = await now();
      const before = await manualCount();
      for (let i = 0; i < 3; i += 1) {
        const [fx, fy] = hits[i % hits.length];
        // Beside a spot that held, not on it: a click on a placed tip would pick it rather than add.
        await page.mouse.click(box.x + box.width * (fx + 0.012 * (i + 1)), box.y + box.height * fy);
        await page.waitForTimeout(1000);
      }
      const result = await settled(t0);
      const burstRow = { change: 'step4 Three adds a second apart (to the last build landing)', medianMs: result.ms, samplesMs: [result.ms], added: (await manualCount()) - before, jobsPerChange: result.jobs };
      console.log(JSON.stringify(burstRow));
      rows.push(burstRow);
    }
    const file = path.join(ROOT, 'scripts', 'perf', 'perf-current.json');
    if (oneRow.medianMs !== null) {
      const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      writeFileSync(file, JSON.stringify({ ...current, addOneSupportMs: oneRow.medianMs, addOneSupportMethod: 'headless Chromium (swiftshader), vite dev server, reference aligner at Supports 4 / 4: one Add supports click to the last worker reply with nothing in flight for 600 ms (scripts/perf/live-bench.mjs)' }, null, 2) + '\n');
    }

    // Controls by their stable `data-ui` names (docs/ui-styling.md), as the walk reads them - the label text moved.
    const slider = (ui) => page.locator(`.dental-side [data-ui="${ui}"] input`);
    const press = (ui) => async (run) => { await slider(ui).focus(); await slider(ui).press(run % 2 ? 'ArrowLeft' : 'ArrowRight'); };
    rows.push(await measure('step4 Tip size (one key press)', press('aligner-tip-size')));
    rows.push(await measure('step4 Lift height (one key press)', press('aligner-lift-height')));
    const raft = slider('aligner-raft');
    rows.push(await measure('step4 Raft toggle', async () => { await raft.click(); }));
    console.log(JSON.stringify({ method: 'headless Chromium (swiftshader), vite dev server, reference aligner; change -> last worker reply with nothing in flight for 600 ms', runs: RUNS, rows }, null, 2));
  } finally {
    await browser?.close();
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(vite.pid), '/T', '/F'], { stdio: 'ignore' });
      else vite.kill('SIGKILL');
    } catch { /* gone */ }
  }
}

await main();
