// Copyright (c) Mixo Creative.

import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { SurfacePath } from '../../core/surfacePath/path';
import { RIM_PATH_PREFERENCE } from './meshChain';
import { seedRimDraft } from './seedFromDetected';

/*
 * SNAP RIM: the whole loop nearest a click, as a drawing the operator can go on editing.
 *
 * TWO SOURCES, IN THIS ORDER (docs/EDIT-WORKFLOW-PLAN.md 7a, round 13 - Fable and Codex both (a)):
 * 1. The aligner's DETECTED loops - the area's outer outline and its opening, the lines Edit rim draws - when it has a
 *    detected area (`snapToLoops`). Measured first (scripts/perf/snapLoopProbe.ts): every local real scan is a CLOSED
 *    shell, and its creases branch everywhere, so of 324 clicks on crease vertices 296 were refused, 27 found a noise
 *    triangle and ONE found a rim. A button that refuses 323 times in 324 is a dead control; the detected loops are
 *    what an operator clicking near the trim line means.
 * 2. Otherwise the mesh's own edge loop (geocore `edge_loop_near`: the closed chain of open or creased edges nearest
 *    the point, or a refusal - never part of a loop), for a model with real open or sharp edges (`snapLoop`).
 *
 * Either way the loop becomes ANCHORS through the same `seedRimDraft` a detected rim takes, so a snapped rim has the
 * handles a detected one has, and every edit after it is the ordinary one.
 *
 * THE MESH LOOP USES THE SAME EDGE RULE AS THE PATH BETWEEN POINTS: the sharp angle and the reach are read from
 * `RIM_PATH_PREFERENCE`, so "an edge the rim can follow" means one thing whether followed point to point or taken whole.
 *
 * Renderer-free and engine-injected, so it is tested without wasm or a canvas.
 */

/** The slice of the engine session `snapLoop` needs. Throws an Error whose message is the refusal code. */
export interface LoopSession {
  edge_loop_near(model: number, point: Float64Array, reachMm: number, sharpDeg: number): Uint32Array;
}

export type SnapOutcome =
  | { readonly kind: 'snapped'; readonly path: SurfacePath }
  /** `no-edge-near`: no edge within reach. `edge-not-a-loop`: the edge ends, branches, or is too small. `unreadable`: anything else. */
  | { readonly kind: 'refused'; readonly code: 'no-edge-near' | 'edge-not-a-loop' | 'unreadable' };

/**
 * No loop shorter than this is a rim, mm of perimeter (round 13, both). It is what the probe's 27 "loops" were: one
 * sharp triangle of scan noise, three vertices a fraction of a millimetre apart. An aligner's opening is tens of mm.
 */
export const SNAP_MIN_PERIMETER_MM = 10;

const [, SHARP_DEG, REACH_MM] = RIM_PATH_PREFERENCE as unknown as [number, number, number, number];

/** Round a closed loop of points (three floats each, the first not repeated), mm. */
function perimeter(points: Float32Array): number {
  const n = points.length / 3;
  let length = 0;
  for (let k = 0; k < n; k += 1) {
    const [a, b] = [k * 3, ((k + 1) % n) * 3];
    length += Math.hypot(points[b]! - points[a]!, points[b + 1]! - points[a + 1]!, points[b + 2]! - points[a + 2]!);
  }
  return length;
}

/**
 * A closed loop as anchors. `normal` is the clicked surface's: every seeded anchor takes it, for the reason
 * `seedFromDetected.ts` gives - it steers the rays that put points between handles back on the surface, and it
 * faces the camera the operator clicked from.
 */
function seeded(points: Float32Array, normal: Vector): SnapOutcome {
  if (points.length < 9 || perimeter(points) < SNAP_MIN_PERIMETER_MM) return { kind: 'refused', code: 'edge-not-a-loop' };
  const path = seedRimDraft({ points, openingDirection: normal });
  return path ? { kind: 'snapped', path } : { kind: 'refused', code: 'edge-not-a-loop' };
}

/**
 * The detected loop nearest `point` (unit-local, like the loops), seeded. Only CLOSED loops are candidates: an open
 * run of an outline is a piece of one, and taking it would hand back part of a rim. No reach: the operator asked for
 * the nearest loop, and on an aligner the two loops are the rims there are. Undefined when there is no closed loop.
 */
export function snapToLoops(loops: readonly { points: Float32Array; closed: boolean }[], point: Vector, normal: Vector): SnapOutcome | undefined {
  let best: { away: number; points: Float32Array } | undefined;
  for (const loop of loops) {
    if (!loop.closed) continue;
    const p = loop.points;
    for (let k = 0; k < p.length; k += 3) {
      const away = (p[k]! - point[0]) ** 2 + (p[k + 1]! - point[1]) ** 2 + (p[k + 2]! - point[2]) ** 2;
      if (!best || away < best.away) best = { away, points: p };
    }
  }
  return best ? seeded(best.points, normal) : undefined;
}

/** The mesh's own edge loop of `model` nearest `point` (unit-local, like `positions`), seeded. */
export function snapLoop(session: LoopSession, model: number, positions: ArrayLike<number>, point: Vector, normal: Vector): SnapOutcome {
  let vertices: Uint32Array;
  try {
    vertices = session.edge_loop_near(model, Float64Array.from(point), REACH_MM, SHARP_DEG);
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    // A bad handle or bad input is a fault of ours, not of the click; it is still said, never swallowed.
    return { kind: 'refused', code: code === 'no-edge-near' || code === 'edge-not-a-loop' ? code : 'unreadable' };
  }
  const points = new Float32Array(vertices.length * 3);
  vertices.forEach((vertex, at) => {
    points[at * 3] = positions[vertex * 3]!;
    points[at * 3 + 1] = positions[vertex * 3 + 1]!;
    points[at * 3 + 2] = positions[vertex * 3 + 2]!;
  });
  return seeded(points, normal);
}
