// Copyright (c) Mixo Creative.

/**
 * ONE JOB: turn an outline drawn as loose segments into its longest ordered loop - the shape `seedRimDraft` walks.
 *
 * APP CODE SINCE 2026-11-29, when it got its caller: Snap rim takes the detected outline loop nearest a click
 * (`snapLoop.ts` `snapToLoops`, round 13 - on real scans the mesh's own creases branch and almost never close, so the
 * detected loops are what an operator means). It was test support until then, measuring in
 * `seedFromContour.real.test.ts` what seeding Edit rim from the visible outline would do; both reviewers chose NOT to
 * seed the OPENING of Edit rim from it (docs/EDIT-WORKFLOW-PLAN.md section 7), and that choice still stands.
 *
 * WHY IT WAS WRITTEN. Edit rim was to open with the rim the operator SEES as draggable points. On an aligner that line is the
 * support area's outer contour (`DentalRegionLines`, `region.outerEdges`), which the engine hands back as unordered
 * segments, six floats each. The engine's own `DentalRim` is NOT that line when detection fell back to a projection:
 * on the reference aligner its `projection-fallback` boundary is 158 points inside about 2 mm at the front of the arch,
 * and seeding from it stacked 19 handles on one spot - the "something small in the middle" the owner met on
 * 2026-11-28. Measured on the same scan, the outer contour is one closed loop of 2665 segments, 217 mm, every
 * endpoint shared by exactly two segments.
 *
 * Endpoints are joined by EXACT position (to 1e-4 mm): the engine emits each shared mesh edge point once per segment
 * from the same vertex arithmetic, so a tolerance wider than rounding would only weld neighbours that are not joined.
 */

/** A loop's points, three floats each, without the first point repeated at the end; `closed` false for an open run. */
export interface ContourLoop {
  readonly points: Float32Array;
  readonly closed: boolean;
  readonly lengthMm: number;
}

const keyAt = (segments: Float32Array, at: number): string =>
  `${segments[at]!.toFixed(4)},${segments[at + 1]!.toFixed(4)},${segments[at + 2]!.toFixed(4)}`;

/** Every chain the segments make, longest first. Branch points (three or more segments) end a chain. */
export function contourLoops(segments: Float32Array): ContourLoop[] {
  const count = Math.floor(segments.length / 6);
  const byEnd = new Map<string, number[]>();
  for (let index = 0; index < count; index += 1) {
    for (const at of [index * 6, index * 6 + 3]) {
      const key = keyAt(segments, at);
      const list = byEnd.get(key);
      if (list) list.push(index); else byEnd.set(key, [index]);
    }
  }
  const used = new Uint8Array(count);
  const loops: ContourLoop[] = [];
  for (let first = 0; first < count; first += 1) {
    if (used[first]) continue;
    used[first] = 1;
    const points: number[] = [segments[first * 6]!, segments[first * 6 + 1]!, segments[first * 6 + 2]!];
    const startKey = keyAt(segments, first * 6);
    let at = first * 6 + 3;
    let closed = false;
    for (;;) {
      const key = keyAt(segments, at);
      if (key === startKey) { closed = true; break; }
      points.push(segments[at]!, segments[at + 1]!, segments[at + 2]!);
      const ends = byEnd.get(key) ?? [];
      if (ends.length !== 2) break; // a dead end, or a branch this cannot order
      const next = ends.find((index) => !used[index]);
      if (next === undefined) break;
      used[next] = 1;
      at = keyAt(segments, next * 6) === key ? next * 6 + 3 : next * 6;
    }
    let lengthMm = 0;
    const n = points.length / 3;
    for (let k = 1; k < n + (closed ? 1 : 0); k += 1) {
      const a = (k - 1) * 3;
      const b = (k % n) * 3;
      lengthMm += Math.hypot(points[b]! - points[a]!, points[b + 1]! - points[a + 1]!, points[b + 2]! - points[a + 2]!);
    }
    loops.push({ points: Float32Array.from(points), closed, lengthMm });
  }
  return loops.sort((a, b) => b.lengthMm - a.lengthMm);
}

/** The longest closed loop the segments make, or undefined when they close none. */
export const longestClosedLoop = (segments: Float32Array): ContourLoop | undefined =>
  contourLoops(segments).find((loop) => loop.closed);
