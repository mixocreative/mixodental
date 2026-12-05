// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the compare pane's table as data - which bare scan pairs with which supported result, what each pair is
 * filed as, and what state it is in. Pure, so the rules are tested without a page (compareRows.test.ts); the pane
 * (comparePane.js) only draws these rows and sends them.
 *
 * Rows are keyed by the bare scan's path: the owner's choices (partner, category, type) survive every redraw, a new
 * drop and a new proposal. A proposal fills only a row the owner has not paired yet - it never overrides a choice.
 */

/** The file name shown for a path on the owner's own page (the AI never sees it - typelab/mcp/fileIds.mjs). */
export const fileName = (path) => String(path).split(/[\\/]/).pop();

/**
 * @param {{ scans: string[], results: string[], proposal?: { pairs: { scan: string, result: string }[] },
 *   previous?: Row[], category?: string }} input
 * @typedef {{ scan: string, result: string | null, category: string, type: string, newType: boolean }} Row
 * @returns {Row[]}
 */
export function buildRows({ scans, results, proposal, previous = [], category = 'aligner' }) {
  const before = new Map(previous.map((row) => [row.scan, row]));
  const proposed = new Map((proposal?.pairs ?? []).map((pair) => [pair.scan, pair.result]));
  return scans.map((scan) => {
    const kept = before.get(scan);
    const chosen = kept?.result && results.includes(kept.result) ? kept.result : null;
    return {
      scan,
      result: chosen ?? (results.includes(proposed.get(scan)) ? proposed.get(scan) : null),
      category: kept?.category ?? category,
      type: kept?.type ?? '',
      newType: kept?.newType ?? false,
    };
  });
}

/** Results paired with more than one scan: the pane marks them, and Line up refuses until each is used once. */
export function doubledResults(rows) {
  const seen = new Map();
  for (const row of rows) if (row.result) seen.set(row.result, (seen.get(row.result) ?? 0) + 1);
  return new Set([...seen].filter(([, count]) => count > 1).map(([result]) => result));
}

const same = (a, b) => String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase();

/** The server's line-up row for a pane row (GET /pairs), or undefined. */
export const lineUpOf = (row, status) => (status?.rows ?? []).find((r) => same(r.scan.path, row.scan) && row.result && same(r.result.path, row.result));

/** What the row's state column says, in words. */
export function rowState(row, status) {
  if (!row.result) return { state: 'unpaired', words: 'Choose its supported result' };
  const lined = lineUpOf(row, status);
  if (!lined) return { state: 'paired', words: 'Not lined up yet' };
  if (lined.state === 'matched') return { state: 'matched', words: `Lined up: gap ${lined.gapMm?.toFixed?.(2) ?? '?'} mm, ${lined.tips} tips` };
  if (lined.state === 'refused' || lined.state === 'failed') return { state: lined.state, words: lined.reason };
  return { state: lined.state, words: lined.state === 'matching' ? 'Lining up...' : lined.state === 'stopped' ? 'Stopped' : 'Waiting' };
}

/** The rows that may be filed now: lined up, with a category and a type folder name. */
export const fileable = (rows, status) => rows.filter((row) => rowState(row, status).state === 'matched' && row.category && /^[a-z0-9][a-z0-9.-]*$/.test(row.type));
