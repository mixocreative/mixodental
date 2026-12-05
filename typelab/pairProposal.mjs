// Copyright (c) Mixo Creative.

/*
 * ONE JOB: propose which bare scan goes with which supported result, by NAME only, for the compare pane to show
 * before the owner confirms. Pure: two lists of file paths in, proposed pairs and the files left over out. Never runs
 * the matcher (pairJob.mjs does) and never decides: the owner pairs or unpairs any row by hand (owner, 2026-12-05:
 * "by telling which file is paired with which supported file").
 *
 * A result pairs with a scan when its name is the scan's name, or the scan's name plus `-sup` (the samples rule) -
 * case and folder ignored, because the two sides are dropped from different places. A name that would pair with two
 * files pairs with none: guessing between two is the owner's call, not this module's.
 */
const stemOf = (path) => path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '').toLowerCase();

/**
 * @param {readonly string[]} scans  the bare scans' paths
 * @param {readonly string[]} results  the supported results' paths
 * @returns {{ pairs: { scan: string, result: string }[], scansLeft: string[], resultsLeft: string[] }}
 */
export function proposePairs(scans, results) {
  const wanted = (result) => stemOf(result).replace(/-sup$/, '');
  const byStem = new Map();
  for (const scan of scans) byStem.set(stemOf(scan), [...(byStem.get(stemOf(scan)) ?? []), scan]);
  const resultsFor = new Map();
  for (const result of results) {
    const match = byStem.get(wanted(result));
    if (match?.length === 1) resultsFor.set(match[0], [...(resultsFor.get(match[0]) ?? []), result]);
  }
  const pairs = [];
  for (const [scan, found] of resultsFor) if (found.length === 1) pairs.push({ scan, result: found[0] });
  const used = new Set(pairs.flatMap((p) => [p.scan, p.result]));
  return {
    pairs: pairs.sort((a, b) => a.scan.localeCompare(b.scan)),
    scansLeft: scans.filter((s) => !used.has(s)),
    resultsLeft: results.filter((r) => !used.has(r)),
  };
}
