import { describe, expect, it } from 'vitest';
import { buildRows, doubledResults, fileable, rowState } from './compareRows.mjs';

const scans = ['C:\\in\\a.stl', 'C:\\in\\b.stl'];
const results = ['C:\\in\\a-sup.stl', 'C:\\in\\x.stl'];

describe('the compare pane\'s rows (compareRows)', () => {
  it('takes a proposal for unpaired rows, and never overrides the owner\'s choice', () => {
    const proposal = { pairs: [{ scan: scans[0]!, result: results[0]! }, { scan: scans[1]!, result: results[0]! }] };
    const first = buildRows({ scans, results, proposal });
    expect(first.map((r) => r.result)).toEqual([results[0], results[0]]);
    expect(doubledResults(first)).toEqual(new Set([results[0]]));
    const chosen = [first[0]!, { ...first[1]!, result: results[1]!, type: 'g' }];
    const again = buildRows({ scans, results, proposal, previous: chosen });
    expect(again.map((r) => [r.result, r.type])).toEqual([[results[0], ''], [results[1], 'g']]);
  });

  it('drops a partner that is no longer held', () => {
    const rows = buildRows({ scans, results: [results[1]!], previous: [{ scan: scans[0]!, result: results[0]!, category: 'denture', type: 'd', newType: false }] });
    expect(rows[0]).toMatchObject({ result: null, category: 'denture', type: 'd' });
  });

  it('says each row\'s state from the server\'s line-up, and files only matched rows with a type', () => {
    const rows = buildRows({ scans, results, proposal: { pairs: [{ scan: scans[0]!, result: results[0]! }, { scan: scans[1]!, result: results[1]! }] } });
    const status = { rows: [
      { scan: { path: 'c:/in/a.stl' }, result: { path: 'C:\\in\\a-sup.stl' }, state: 'matched', gapMm: 0.041, tips: 37 },
      { scan: { path: scans[1] }, result: { path: results[1] }, state: 'refused', reason: 'gap 1.2 mm' },
    ] };
    expect(rowState(rows[0]!, status)).toEqual({ state: 'matched', words: 'Lined up: gap 0.04 mm, 37 tips' });
    expect(rowState(rows[1]!, status)).toEqual({ state: 'refused', words: 'gap 1.2 mm' });
    expect(fileable(rows, status)).toEqual([]);
    expect(fileable([{ ...rows[0]!, type: 'g' }, rows[1]!], status).map((r) => r.scan)).toEqual([scans[0]]);
  });
});
