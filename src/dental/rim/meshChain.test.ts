import { describe, expect, it } from 'vitest';
import { meshChain, type ChainSession } from './meshChain';

// Four vertices on a line, and one far off it: index 4 makes a detour.
const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 1, 50, 0);
const session = (answer: number[] | Error): ChainSession => ({
  surface_path: () => { if (answer instanceof Error) throw answer; return Uint32Array.from(answer); },
});

describe('meshChain', () => {
  it('turns vertex indices into positions', () => {
    expect(meshChain(session([0, 1, 2, 3]), 1, positions)([0, 0, 0], [3, 0, 0])).toEqual([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]]);
  });

  it('a refusal from the engine is undefined, so the spline keeps the span', () => {
    expect(meshChain(session(new Error('not-connected')), 1, positions)([0, 0, 0], [3, 0, 0])).toBeUndefined();
  });

  it('a chain that detours far from what was drawn is refused', () => {
    // 3 mm apart, but the chain runs ~100 mm out to vertex 4 and back: past 3x + 2 mm.
    expect(meshChain(session([0, 4, 3]), 1, positions)([0, 0, 0], [3, 0, 0])).toBeUndefined();
  });
});
