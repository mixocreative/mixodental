import { describe, expect, it } from 'vitest';
import { proposePairs } from './pairProposal.mjs';

describe('pairs proposed by name (pairProposal)', () => {
  it('pairs a result named like its scan, or like its scan plus -sup, across folders and case', () => {
    const got = proposePairs(['C:/in/Case 1.stl', 'C:/in/case 2.stl'], ['D:/out/CASE 1.stl', 'D:/out/case 2-sup.stl']);
    expect(got.pairs).toEqual([{ scan: 'C:/in/Case 1.stl', result: 'D:/out/CASE 1.stl' }, { scan: 'C:/in/case 2.stl', result: 'D:/out/case 2-sup.stl' }]);
    expect(got.scansLeft).toEqual([]);
    expect(got.resultsLeft).toEqual([]);
  });

  it('leaves unlike names for the owner to pair by hand', () => {
    const got = proposePairs(['a/x.stl'], ['b/export_7.stl']);
    expect(got.pairs).toEqual([]);
    expect(got.scansLeft).toEqual(['a/x.stl']);
    expect(got.resultsLeft).toEqual(['b/export_7.stl']);
  });

  it('pairs nothing where a name would fit two files, rather than guess', () => {
    const twoScans = proposePairs(['a/x.stl', 'b/X.stl'], ['c/x-sup.stl']);
    expect(twoScans.pairs).toEqual([]);
    const twoResults = proposePairs(['a/x.stl'], ['c/x.stl', 'd/x-sup.stl']);
    expect(twoResults.pairs).toEqual([]);
    expect(twoResults.resultsLeft).toHaveLength(2);
  });
});
