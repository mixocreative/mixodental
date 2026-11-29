import { describe, expect, it } from 'vitest';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { SurfacePath } from './path';
import { spanCurve } from './spline';
import { chainSpans, resamplePolyline, splineSpans } from './spanSampler';

const path = (points: Vector[], closed = false): SurfacePath =>
  ({ closed, anchors: points.map((position) => ({ position, normal: [0, 1, 0] as Vector })) });

describe('span samplers', () => {
  const drawn = path([[0, 0, 0], [10, 0, 0], [10, 0, 10]]);

  it('the spline sampler is the curve the app always drew', () => {
    expect(splineSpans(drawn, 0, 1)).toEqual(spanCurve(drawn, 0, 1));
  });

  it('a chain span runs anchor -> mesh chain -> anchor, and is asked for once per span', () => {
    const asked: string[] = [];
    const spans = chainSpans((a, b) => { asked.push(`${a}>${b}`); return [[1, 0, 0], [9, 0, 0]]; });
    expect(spans(drawn, 0, 1)).toEqual([[0, 0, 0], [1, 0, 0], [9, 0, 0], [10, 0, 0]]);
    spans(drawn, 0, 1);
    expect(asked).toHaveLength(1);
    // A moved anchor is a new span: the drag asks again for the spans that touch it, and only those.
    spans(path([[0, 0, 0], [11, 0, 0]]), 0, 1);
    expect(asked).toHaveLength(2);
  });

  it('a span the engine refuses falls back to the spline for that span only', () => {
    const spans = chainSpans(() => undefined);
    expect(spans(drawn, 1, 2)).toEqual(spanCurve(drawn, 1, 2));
  });

  it('a resampled polyline keeps its ends and lies on it', () => {
    const out = resamplePolyline([[0, 0, 0], [1, 0, 0], [1, 0, 2]], 0.5);
    expect(out[0]).toEqual([0, 0, 0]);
    expect(out[out.length - 1]).toEqual([1, 0, 2]);
    expect(out).toHaveLength(7);   // 3 mm at 0.5 mm: 0, 0.5, 1 | 1.5, 2, 2.5 along, then the end
    for (const [x, , z] of out) expect(x === 1 || z === 0).toBe(true);
  });
});
