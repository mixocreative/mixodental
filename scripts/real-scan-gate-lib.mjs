// Pure logic of the real-scan gate (no file or process access): turn a batch row into a baseline
// record and diff two records. Kept apart so it is unit-tested with synthetic data.
import { savesByType } from '../src/dentalTypes/typeSaves.mjs';

/**
 * What a run that found `scansFound` scans is allowed to be called.
 *
 * The gate used to print a tidy "skipped, no local scans" line and `exit(0)`, so a green
 * `gate:real` meant EITHER "every scan agreed with the baseline" OR "I looked at nothing", with no
 * way to tell which (2026-11-11 audit, MIXO-07). Finding nothing is now a failure, and the operator
 * who legitimately has no scans has to say so — at which point the word is NOT RUN, never PASS.
 *
 * A PARTIAL run was never the silent case and needs nothing here: `compareRuns` reports a baseline
 * case that did not run as a difference, so a half-present fixture set already fails by name.
 *
 * @returns 'run' | 'not-run' (allowed, verified nothing) | 'blind' (a failure)
 */
export function scanCoverage(scansFound, allowNoScans) {
  if (scansFound > 0) return 'run';
  return allowNoScans ? 'not-run' : 'blind';
}

/*
 * THE GATE REVIEWS WHAT THE APP RUNS (round 36, 2026-12-02). New aligners start on the saved type `aligner-generic`
 * (src/dentalTypes/appDefaults.ts `ALIGNER_TYPE_ID`), which the app registers with its OWN thresholds - not on the
 * engine's built-in `reference-aligner`. Until round 36 this gate reviewed aligners on the built-in, which agreed with
 * the app only while Generic was an exact copy of it; round 36 changed one Generic number and the copy ended.
 * appDefaults.test.ts pins this id to ALIGNER_TYPE_ID (a .mjs cannot import the .ts), so the two cannot drift.
 */
export const APP_ALIGNER_TYPE = 'aligner-generic';
/*
 * A RETAINER is its own category on the aligner pipeline and runs on its own saved type (src/components/purposes.ts:
 * "one with no built-in [starts] on the first of its types"); `retainer` is its only one. The built-in it used to run
 * here is a different profile. real-scan-gate.test.mjs fails when a second retainer type appears, because then "the
 * first of its types" needs reading again before this id can be trusted.
 */
export const APP_RETAINER_TYPE = 'retainer';
/** Category -> the saved type the app runs a case of it on. A category not listed runs the engine's built-in, as the app does (a denture). */
export const APP_TYPES = { aligner: APP_ALIGNER_TYPE, retainer: APP_RETAINER_TYPE };

/**
 * The save in force of type `id` in `category` among `paths` - its newest, by the one rule the app and the workbench
 * share (typeSaves.mjs) - or null when that type has no save.
 */
export function typeInForcePath(paths, category, id) {
  const type = savesByType(paths).types.find((t) => t.category === category && t.id === id);
  return type?.saves[0]?.path ?? null;
}

/** Row fields compared exactly. Timings and file names are deliberately absent. */
export const NUMBER_FIELDS = ['tipsPlaced', 'tipsLeftOut', 'islandsUnresolved', 'printAngleDeg'];
export const TEXT_FIELDS = ['tipsBySource', 'unresolvedIslands', 'verdict', 'result', 'reason'];

/** Reduces one batch summary row plus the SHA-256 of each output file to the record the baseline stores. */
export function recordOf(row, hashes) {
  const record = {};
  for (const field of NUMBER_FIELDS) record[field] = row[field] ?? null;
  for (const field of TEXT_FIELDS) record[field] = row[field] ?? '';
  record.hashes = { ...hashes };
  return record;
}

/** Differences between the saved and the current record: [{ field, was, now }]. Hashes are skipped when `numbersOnly`. */
export function diffRecords(saved, current, numbersOnly = false) {
  const out = [];
  for (const field of [...NUMBER_FIELDS, ...TEXT_FIELDS]) {
    if (saved[field] !== current[field]) out.push({ field, was: saved[field], now: current[field] });
  }
  if (!numbersOnly) {
    const names = new Set([...Object.keys(saved.hashes ?? {}), ...Object.keys(current.hashes ?? {})]);
    for (const name of [...names].sort()) {
      const was = saved.hashes?.[name];
      const now = current.hashes?.[name];
      if (was !== now) out.push({ field: `sha256 ${name}`, was: was ? was.slice(0, 10) : '(none)', now: now ? now.slice(0, 10) : '(none)' });
    }
  }
  return out;
}

/**
 * Compares a whole run with the baseline. `baseline.cases` and `runs` are keyed by case id.
 * Returns { differences: [{ id, kind, problems }], ok }. A case missing on either side is a difference.
 * Cases listed in `baseline.nondeterministic` are compared on numbers and text only.
 */
export function compareRuns(baseline, runs, kinds) {
  const differences = [];
  const volatile = baseline.nondeterministic ?? {};
  const inScope = (kind) => !kinds || kinds.includes(kind);
  for (const [id, saved] of Object.entries(baseline.cases)) {
    if (!inScope(saved.kind)) continue;
    const now = runs[id];
    if (!now) { differences.push({ id, kind: saved.kind, problems: [{ field: 'case', was: 'in baseline', now: 'not found / not run' }] }); continue; }
    const problems = diffRecords(saved.record, now.record, id in volatile);
    if (problems.length) differences.push({ id, kind: saved.kind, problems });
  }
  for (const [id, now] of Object.entries(runs)) {
    if (!(id in baseline.cases)) differences.push({ id, kind: now.kind, problems: [{ field: 'case', was: '(not in baseline)', now: 'new scan' }] });
  }
  return { differences, ok: differences.length === 0 };
}

/** Compact table text for the differences. */
export function formatDifferences(differences) {
  if (differences.length === 0) return 'No differences.';
  const lines = [];
  for (const d of differences) {
    lines.push(`${d.kind} ${d.id}`);
    for (const p of d.problems) lines.push(`    ${p.field}: ${JSON.stringify(p.was)} -> ${JSON.stringify(p.now)}`);
  }
  return lines.join('\n');
}
