import { describe, expect, it } from 'vitest';
import { RIM_PATH_PREFERENCE } from './meshChain';
import { snapLoop, snapToLoops, type LoopSession } from './snapLoop';

// A 40 mm square ring of 16 vertices in z = 0 - a loop big enough to earn several handles.
const ring: number[] = [];
for (let k = 0; k < 16; k += 1) {
  const angle = (k / 16) * Math.PI * 2;
  ring.push(20 * Math.cos(angle), 20 * Math.sin(angle), 0);
}
const positions = Float32Array.from(ring);
const loop = Uint32Array.from({ length: 16 }, (_, k) => k);

const session = (answer: Uint32Array | Error, seen?: unknown[]): LoopSession => ({
  edge_loop_near: (...args) => { seen?.push(args); if (answer instanceof Error) throw answer; return answer; },
});

describe('snapLoop', () => {
  it('turns the loop into a closed drawing whose handles sit on the loop', () => {
    const outcome = snapLoop(session(loop), 7, positions, [20, 0, 0], [0, 0, 1]);
    expect(outcome.kind).toBe('snapped');
    if (outcome.kind !== 'snapped') return;
    expect(outcome.path.closed).toBe(true);
    expect(outcome.path.anchors.length).toBeGreaterThanOrEqual(3);
    for (const anchor of outcome.path.anchors) {
      expect(Math.hypot(anchor.position[0], anchor.position[1])).toBeCloseTo(20, 3);
      expect(anchor.normal).toEqual([0, 0, 1]);
    }
  });

  it('asks with the reach and sharp angle the drawn line follows edges by', () => {
    const seen: unknown[] = [];
    snapLoop(session(loop, seen), 7, positions, [20, 0, 0], [0, 0, 1]);
    const [model, point, reach, sharp] = seen[0] as [number, Float64Array, number, number];
    expect([model, Array.from(point), reach, sharp]).toEqual([7, [20, 0, 0], RIM_PATH_PREFERENCE[2], RIM_PATH_PREFERENCE[1]]);
  });

  it('refuses a loop under 10 mm round: the noise triangle a scanned crease makes is not a rim', () => {
    const triangle = Float32Array.of(0, 0, 0, 0.3, 0, 0, 0, 0.3, 0);
    const tiny = snapLoop(session(Uint32Array.of(0, 1, 2)), 7, triangle, [0, 0, 0], [0, 0, 1]);
    expect(tiny).toEqual({ kind: 'refused', code: 'edge-not-a-loop' });
  });

  it('takes the nearest CLOSED detected loop, never an open run, and nothing when none is closed', () => {
    const outer = { points: positions, closed: true };
    const hole = { points: Float32Array.from(ring.map((x, k) => (k % 3 === 2 ? x : x / 4))), closed: true };
    const nearHole = snapToLoops([outer, hole], [5, 0, 0], [0, 0, 1]);
    expect(nearHole?.kind).toBe('snapped');
    if (nearHole?.kind === 'snapped') expect(Math.hypot(...nearHole.path.anchors[0]!.position.slice(0, 2) as [number, number])).toBeCloseTo(5, 3);
    const nearOuter = snapToLoops([outer, hole], [19, 0, 0], [0, 0, 1]);
    if (nearOuter?.kind === 'snapped') expect(Math.hypot(...nearOuter.path.anchors[0]!.position.slice(0, 2) as [number, number])).toBeCloseTo(20, 3);
    expect(snapToLoops([{ points: positions, closed: false }], [20, 0, 0], [0, 0, 1])).toBeUndefined();
  });

  it('names the engine refusal, and anything else as unreadable rather than swallowing it', () => {
    expect(snapLoop(session(new Error('no-edge-near')), 7, positions, [0, 0, 0], [0, 0, 1])).toEqual({ kind: 'refused', code: 'no-edge-near' });
    expect(snapLoop(session(new Error('edge-not-a-loop')), 7, positions, [0, 0, 0], [0, 0, 1])).toEqual({ kind: 'refused', code: 'edge-not-a-loop' });
    expect(snapLoop(session(new Error('INVALID_HANDLE')), 7, positions, [0, 0, 0], [0, 0, 1])).toEqual({ kind: 'refused', code: 'unreadable' });
  });
});
