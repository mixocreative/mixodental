// Real-scan gate: every local real scan through the batch review, diffed against a saved baseline.
//
//   npm run gate:real                       compare; exit 1 on any difference
//   npm run gate:real -- --kinds denture    subset: any samples/ category (aligner, denture, retainer, ...)
//   npm run gate:real -- --update           write a new baseline (only when explicitly wanted)
//   npm run gate:real -- --allow-no-scans   a machine with no scans may pass - as NOT RUN, not PASS
//
// Local only, never CI: the scans are patient data and live in git-ignored samples. One scan
// at a time (peak memory). Scans are read in place. The baseline holds numbers and hashes only, keyed by
// kind + a truncated SHA-256 of the scan's bytes, so no file name appears in it.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_TYPES, compareRuns, formatDifferences, recordOf, scanCoverage, typeInForcePath } from './real-scan-gate-lib.mjs';
import { sampleCategories, sampleScans } from './samples.mjs';
import { viteNodeCli } from './viteNodeCli.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(root, 'scripts', 'baselines', 'real-scan-baseline.json');
/*
 * kind label -> the pipeline kind the batch is told. A kind IS a samples/ category folder, read at any depth
 * (scripts/samples.mjs), so a new type folder needs no change here. A category the pipeline has no profile
 * for runs as an aligner: a retainer is printed the same way. Until 2026-11-26 the kinds were fixed folder
 * names (case-denture, case-aligner, case-emaaligner), and the owner's re-sort left two of them pointing
 * at nothing. The baseline is keyed by kind + the scan's hash, so moving a scan between categories
 * changes its key: rerun with --update for that kind after a deliberate move.
 */
const batchKindOf = (category) => (category === 'denture' ? 'denture' : 'aligner');
const SETS = Object.fromEntries(sampleCategories().map((category) => [category, { dir: `samples/${category}`, batchKind: batchKindOf(category) }]));

const args = process.argv.slice(2);
const update = args.includes('--update');
const kindsAt = args.indexOf('--kinds');
const kinds = kindsAt < 0 ? Object.keys(SETS) : (args[kindsAt + 1] ?? '').split(',').filter(Boolean);
for (const kind of kinds) if (!SETS[kind]) { console.error(`Unknown kind "${kind}". Use: ${Object.keys(SETS).join(', ')}`); process.exit(2); }

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const scans = [];
/** Fixture folders this machine does not have, so the run can say what it could not look at. */
const absent = [];
for (const kind of kinds) {
  const found = sampleScans(kind).filter((file) => file.toLowerCase().endsWith('.stl'));
  if (found.length === 0) { absent.push(SETS[kind].dir); continue; }
  for (const file of found) scans.push({ kind, file, id: `${kind}-${sha(readFileSync(file)).slice(0, 12)}` });
}
/** What this run covered, printed on every verdict so a reduced run cannot read like a full one. */
const scope = kindsAt < 0 ? 'all kinds' : `kinds ${kinds.join(',')}`;
if (absent.length) console.error(`real-scan gate: no fixture folder for ${absent.join(', ')} - those scans could not run.`);

/*
 * A GATE THAT LOOKED AT NOTHING MUST NOT EXIT 0 (2026-11-11 audit, MIXO-07).
 *
 * This was `console.log('skipped') ; process.exit(0)`, so "gate:real PASS" meant either "13 scans
 * agreed with the baseline" or "there were no scans on this machine" - the same exit code and a
 * cheerful line for both. The early exit also jumped over the baseline, which is the one thing that
 * knows how much SHOULD have run.
 *
 * A partial run needs nothing here: `compareRuns` reports an in-scope baseline case that did not run
 * as a difference, so a half-present fixture set already fails and names the cases it missed
 * (pinned in real-scan-gate.test.mjs).
 */
const coverage = scanCoverage(scans.length, args.includes('--allow-no-scans'));
if (coverage === 'blind') {
  console.error(`real-scan gate: FAIL - found no scans at all (${scope}), so it verified NOTHING.`);
  console.error(`  looked in: ${kinds.map((kind) => SETS[kind].dir).join(', ') || 'samples/ (no category folders)'}`);
  console.error('  The scans are patient data and are not in git. Put them back under samples/<category>/,');
  console.error('  or pass --allow-no-scans on a machine that is meant not to have them.');
  process.exit(1);
}
if (coverage === 'not-run') {
  console.log(`real-scan gate: NOT RUN - no local scans (${scope}). It verified NOTHING; --allow-no-scans was given.`);
  process.exit(0);
}

/*
 * Each set runs on the saved type the app runs a case of that category on, its save in force (real-scan-gate-lib.mjs
 * APP_TYPES says which and why; a denture runs the built-in, as in the app). The baseline records WHICH save each set was
 * made on, so a new save fails the gate until someone looks at what it moved and re-baselines - never a silent drift.
 */
const typeRun = {};
for (const kind of kinds) {
  const id = APP_TYPES[kind];
  if (!id) continue;
  const folder = join(root, 'types', kind);
  typeRun[kind] = typeInForcePath(existsSync(folder) ? readdirSync(folder).map((name) => `types/${kind}/${name}`) : [], kind, id);
  if (!typeRun[kind]) {
    console.error(`real-scan gate: FAIL - the app's ${kind} type ${id} has no save under types/${kind}, so the ${kind} set cannot run what the app runs.`);
    process.exit(1);
  }
  console.log(`${kind} set runs on ${typeRun[kind]}`);
}
/** The batch's environment for one scan: its category's app type when it has one, nothing type-related otherwise. */
function batchEnv(kind) {
  const { MIXO_TYPE_FILE: _file, MIXO_TYPE_ID: _id, ...env } = process.env;
  return typeRun[kind] ? { ...env, MIXO_TYPE_FILE: join(root, typeRun[kind]) } : env;
}

function hashOutputs(out) {
  const hashes = {};
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      else if (/\.glb$|-peel\.json$/.test(entry.name)) hashes[`${prefix}${entry.name}`] = sha(readFileSync(join(dir, entry.name)));
    }
  };
  walk(out, '');
  return hashes;
}

const work = mkdtempSync(join(tmpdir(), 'mixo-real-gate-'));
const runs = {};
const started = Date.now();
try {
  for (const [k, scan] of scans.entries()) {
    const out = join(work, 'out');
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    process.stdout.write(`[${k + 1}/${scans.length}] ${scan.id} ... `);
    const run = spawnSync(process.execPath, [viteNodeCli, '--script', join(root, 'typelab', 'batch.ts'),
      '--kind', SETS[scan.kind].batchKind, '--out', out, scan.file], { cwd: root, env: batchEnv(scan.kind), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const summaryFile = join(out, 'summary.json');
    if (!existsSync(summaryFile)) { console.log('FAILED (no summary)'); console.error((run.stderr || '').slice(-600)); process.exit(1); }
    const row = JSON.parse(readFileSync(summaryFile, 'utf8')).cases[0];
    runs[scan.id] = { kind: scan.kind, record: recordOf(row, hashOutputs(out)) };
    console.log(`${row.result}${row.verdict ? ` / ${row.verdict}` : ''}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`ran ${scans.length} scan(s) in ${Math.round((Date.now() - started) / 1000)} s`);

const saved = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : { cases: {}, nondeterministic: {} };
/** The save each set's baseline was made on; `alignerType` is how round 36's first baseline wrote the aligner's. */
const savedTypes = { ...(saved.alignerType ? { aligner: saved.alignerType } : {}), ...(saved.types ?? {}) };
if (update) {
  const cases = { ...saved.cases };
  for (const id of Object.keys(cases)) if (kinds.includes(cases[id].kind)) delete cases[id];
  for (const [id, run] of Object.entries(runs)) cases[id] = run;
  const next = { note: 'Numbers and hashes only; keyed by kind + SHA-256 of the scan bytes. Written by npm run gate:real -- --update.',
    types: { ...savedTypes, ...typeRun }, nondeterministic: saved.nondeterministic ?? {}, cases };
  const changes = compareRuns(saved, runs, kinds);
  console.log(saved.cases && Object.keys(saved.cases).length ? formatDifferences(changes.differences) : `new baseline: ${Object.keys(runs).length} case(s)`);
  mkdirSync(dirname(BASELINE), { recursive: true });
  writeFileSync(BASELINE, JSON.stringify(next, null, 2) + '\n');
  console.log(`baseline written: ${BASELINE}`);
  process.exit(0);
}
if (Object.keys(saved.cases).length === 0) { console.error('No baseline yet. Create it with: npm run gate:real -- --update'); process.exit(1); }
const result = compareRuns(saved, runs, kinds);
console.log(formatDifferences(result.differences));
// A baseline made on another save of a set's app type vouches for numbers this run did not use.
const moved = Object.entries(typeRun).filter(([kind, path]) => savedTypes[kind] !== path);
for (const [kind, path] of moved) console.log(`the app's ${kind} type is now ${path}; the baseline was made on ${savedTypes[kind] ?? 'the built-in profile'} - look at the differences, then re-baseline with --update --kinds ${kind}`);
const ok = result.ok && moved.length === 0;
console.log(ok ? `real-scan gate: PASS (${scans.length} scan(s), ${scope})` : `real-scan gate: FAIL (${result.differences.length} case(s) differ${moved.length ? `, ${moved.map(([kind]) => kind).join('+')} type changed` : ''}, ${scans.length} scan(s) ran, ${scope})`);
process.exit(ok ? 0 : 1);
