// Copyright (c) Mixo Creative.

/*
 * ONE JOB: line up the pairs the owner confirmed, one after another, in the background, and say how each went. The
 * server starts it and answers its rows while it runs; the page and the MCP server both read the same rows.
 *
 * Each row ends in a named state, never silence: matched (gap, how many support tips were found), refused (the
 * matcher's own reason - above 0.5 mm, multi-part mismatch...), failed (the matcher could not run, with why), or
 * stopped. The matcher is the existing one (targetMatch.mjs), its answers kept by the two files' contents, so a pair
 * matched before costs nothing and the fit reads exactly what the page showed.
 *
 * ONE ROW AT A TIME: a matcher holds both meshes and runs for up to a minute; the lab may be building and fitting
 * beside it. One job at a time: a second start while one runs is refused with a reason.
 *
 * TRAP: the matcher must never run on the server's own thread - targetMatch's blocking form froze every page request
 * for the length of a match. This job uses matchTargetAsync only.
 */
import { contentId, hashFile } from './intake.mjs';
import { matchTargetAsync } from './targetMatch.mjs';

/** Why a refused pair usually is, for the owner and the AI to act on (samples/README.md, "the naming rule"). */
export const REFUSAL_ADVICE = 'Usual causes: the supported file was made from an earlier or re-trimmed scan, the two files are not partners, or one side has stray pieces. Check the pairing, or file the right scan.';

/**
 * @param {{ match?: typeof matchTargetAsync, hash?: (path: string) => string }} [deps] for the module's own test
 */
export function createPairJob({ match = matchTargetAsync, hash = hashFile } = {}) {
  let job = null;
  let current = null;

  async function work(run) {
    for (const row of run.rows) {
      if (run.stopped) { if (row.state === 'waiting') row.state = 'stopped'; continue; }
      row.state = 'matching';
      try {
        row.scan.sha256 ??= hash(row.scan.path);
        row.result.sha256 ??= hash(row.result.path);
      } catch (error) {
        Object.assign(row, { state: 'failed', reason: `a file could not be read: ${error.code ?? error.message}` });
        continue;
      }
      row.id = `${contentId(row.scan.sha256)}+${contentId(row.result.sha256).slice(1)}`;
      current = match(row.scan.path, row.result.path);
      const answer = await current.promise;
      current = null;
      if (answer.status === 'ok') {
        Object.assign(row, { state: 'matched', reason: '', gapMm: answer.rms_mm ?? null, tips: answer.contacts?.length ?? 0,
          turned: answer.moved ?? null, registration: answer.registration ?? null, cached: Boolean(answer.cached) });
      } else if (run.stopped) {
        row.state = 'stopped';
      } else if (answer.path === null) {
        Object.assign(row, { state: 'failed', reason: answer.reason ?? 'the matcher did not answer' });
      } else {
        Object.assign(row, { state: 'refused', reason: `${answer.reason ?? 'it did not line up'}. ${REFUSAL_ADVICE}` });
      }
    }
    run.running = false;
  }

  return {
    /** Starts lining up `pairs` ({ scan: path, result: path }[]); refused while one runs. */
    start(pairs) {
      if (job?.running) return { error: 'a pairing is already running - wait for it, or stop it' };
      if (!Array.isArray(pairs) || pairs.length === 0) return { error: 'no pairs to line up' };
      job = { running: true, stopped: false, rows: pairs.map(({ scan, result }) => ({ scan: { path: scan }, result: { path: result }, state: 'waiting', reason: '' })) };
      work(job);
      return { ok: true };
    },
    /** The rows as they stand. */
    status() {
      return job ? { running: job.running, rows: job.rows } : { none: true };
    },
    stop() {
      if (!job?.running) return { stopped: false };
      job.stopped = true;
      current?.stop();
      return { stopped: true };
    },
  };
}
