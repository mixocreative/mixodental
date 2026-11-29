import { describe, expect, it } from 'vitest';
import { contourLoops, longestClosedLoop } from './contourLoop';

/** A polygon as loose segments, in a shuffled order and with some segments reversed, as the engine may emit them. */
function segmentsOf(points: readonly (readonly [number, number, number])[], closed: boolean): Float32Array {
  const pairs: number[][] = [];
  const last = closed ? points.length : points.length - 1;
  for (let k = 0; k < last; k += 1) {
    const a = points[k]!;
    const b = points[(k + 1) % points.length]!;
    pairs.push(k % 2 === 0 ? [...a, ...b] : [...b, ...a]);
  }
  // A fixed shuffle: reverse, then swap halves.
  const shuffled = [...pairs.slice(pairs.length >> 1), ...pairs.slice(0, pairs.length >> 1)].reverse();
  return Float32Array.from(shuffled.flat());
}

const circle = (radius: number, n: number, z = 0): [number, number, number][] =>
  Array.from({ length: n }, (_, k) => [radius * Math.cos((2 * Math.PI * k) / n), radius * Math.sin((2 * Math.PI * k) / n), z]);

describe('contourLoops', () => {
  it('orders loose, shuffled, reversed segments into one closed loop with its length', () => {
    const [loop] = contourLoops(segmentsOf(circle(10, 64), true));
    expect(loop!.closed).toBe(true);
    expect(loop!.points.length / 3).toBe(64);
    expect(loop!.lengthMm).toBeCloseTo(64 * 2 * 10 * Math.sin(Math.PI / 64), 3);
  });

  it('keeps consecutive points one segment apart - an ordered walk, not a scatter', () => {
    const [loop] = contourLoops(segmentsOf(circle(10, 32), true));
    const step = 2 * 10 * Math.sin(Math.PI / 32);
    const p = loop!.points;
    for (let k = 1; k < p.length / 3; k += 1) {
      expect(Math.hypot(p[k * 3]! - p[k * 3 - 3]!, p[k * 3 + 1]! - p[k * 3 - 2]!, p[k * 3 + 2]! - p[k * 3 - 1]!)).toBeCloseTo(step, 3);
    }
  });

  it('separates two loops and returns the longest closed one first', () => {
    const both = Float32Array.from([...segmentsOf(circle(4, 20, 1), true), ...segmentsOf(circle(25, 80), true)]);
    const loops = contourLoops(both);
    expect(loops).toHaveLength(2);
    expect(longestClosedLoop(both)!.lengthMm).toBeGreaterThan(150);
  });

  it('reports an open run as open, and no closed loop when none closes', () => {
    const open = segmentsOf(circle(10, 16).slice(0, 9), false);
    expect(contourLoops(open)[0]!.closed).toBe(false);
    expect(longestClosedLoop(open)).toBeUndefined();
  });

  it('is empty for no segments', () => {
    expect(contourLoops(new Float32Array())).toEqual([]);
  });
});
