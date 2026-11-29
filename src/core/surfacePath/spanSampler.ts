import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { SurfacePath } from './path';
import { spanCurve } from './spline';

/*
 * One job: the points along one span of a drawn path, so the drawing, the pick and Done share ONE sampler.
 *
 * Two samplers, one shape. `splineSpans` is the centripetal curve the app always drew. `chainSpans` asks
 * the engine for a path ALONG THE MESH between the two anchors (`GeometrySession.surface_path`, geocore
 * docs/requests/surface-path.md): a chain of mesh vertices, so it cannot leave the surface, and it hugs a
 * trim or crease that runs between the two points - which the owner asked for ("the path should always
 * stick to the closest edge in between, so no tips get lifted away"). A span the engine refuses (no
 * vertex near an anchor, two bodies) falls back to the spline for that span only, so one odd spot does
 * not void the drawing.
 *
 * THE TRAP IS USING TWO. `rimDraftGeometry.linePositions` draws a span and `rimTarget.rimTargetAt`
 * judges a press against it; if they sampled differently, the operator could press the line they see
 * and have nothing happen (1.14 mm apart once, past the 1 mm reach - see `SPAN_SAMPLES`). Hand the SAME
 * sampler to both, and to `drawnRim`.
 */

/** The points of span `from`..`to`, both anchors included, first and last exactly on them. */
export type SpanSampler = (path: SurfacePath, from: number, to: number) => Vector[];

/** The spline the app has always drawn (`spanCurve`). */
export const splineSpans: SpanSampler = (path, from, to) => spanCurve(path, from, to);

/** The mesh path between two points (positions of its vertices), or undefined when the engine refuses. */
export type ChainFinder = (from: Vector, to: Vector) => Vector[] | undefined;

/** How many spans a sampler remembers: far more than a rim has, so a drag recomputes only its own two. */
const REMEMBERED_SPANS = 512;

/**
 * Spans along the mesh, from `find`, remembered by their two anchor positions: a drag moves one anchor,
 * so only the two spans touching it are asked for again (measured: 4 ms a span on the 373,956-triangle
 * reference aligner, once the engine's graph is built).
 */
export function chainSpans(find: ChainFinder): SpanSampler {
  const kept = new Map<string, Vector[] | undefined>();
  return (path, from, to) => {
    const a = path.anchors[from]!.position;
    const b = path.anchors[to]!.position;
    const key = `${a.join(',')}|${b.join(',')}`;
    if (!kept.has(key)) {
      if (kept.size >= REMEMBERED_SPANS) kept.clear();
      const chain = find(a, b);
      // The chain runs between the vertices NEAREST the anchors; the anchors themselves are its ends,
      // so the line meets the markers and a press is measured from where the handle really is.
      kept.set(key, chain && chain.length > 0 ? [a, ...chain, b] : undefined);
    }
    return kept.get(key) ?? spanCurve(path, from, to);
  };
}

/**
 * A polyline resampled every `spacing` mm along its length, first and last points kept. Every sample lies
 * on a segment of the input, so a polyline on the surface resamples onto the surface.
 */
export function resamplePolyline(points: readonly Vector[], spacing: number): Vector[] {
  if (points.length < 2 || !(spacing > 0)) return points.slice();
  const out: Vector[] = [points[0]!];
  // `since`: distance travelled since the last sample. A sample landing exactly on a joint is taken
  // there (<=), so the next segment starts a whole spacing on, not half of one.
  let since = 0;
  for (let at = 1; at < points.length; at += 1) {
    const [p, q] = [points[at - 1]!, points[at]!];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    let along = spacing - since;
    while (along <= length + 1e-9) {
      const t = length > 0 ? along / length : 0;
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      along += spacing;
    }
    since = length - (along - spacing);
  }
  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  if (tail[0] !== last[0] || tail[1] !== last[1] || tail[2] !== last[2]) out.push(last);
  return out;
}
