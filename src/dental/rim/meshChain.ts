import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { ChainFinder } from '../../core/surfacePath/spanSampler';

/*
 * One job: an engine session's `surface_path` as a `ChainFinder` for the drawn rim (`spanSampler.ts`).
 *
 * The numbers are the rim's, so they live here and not in the engine (docs/GEOCORE-BOUNDARY.md rule 4):
 * a trim or crease edge costs half its length, so a span follows one that runs between its anchors;
 * an anchor more than 2 mm from every vertex is not on this mesh.
 *
 * THE DETOUR GUARD. Preferring edges means a span may follow a crease the long way round. A chain more
 * than `DETOUR_RATIO` times the straight distance (plus `DETOUR_SLACK_MM`) is not what the operator
 * drew between two neighbouring handles, so it counts as refused and that span keeps the spline.
 */

/** [edge discount, sharp angle in degrees, snap reach mm, longest path mm] - the wasm call's order. */
export const RIM_PATH_PREFERENCE = Float64Array.of(0.5, 30, 2, 400);
export const DETOUR_RATIO = 3;
export const DETOUR_SLACK_MM = 2;

export interface ChainSession {
  surface_path(model: number, start: Float64Array, end: Float64Array, preference: Float64Array): Uint32Array;
}

/** The mesh path between two points of `model` (vertex positions from `positions`), or undefined. */
export function meshChain(session: ChainSession, model: number, positions: ArrayLike<number>): ChainFinder {
  return (from, to) => {
    let vertices: Uint32Array;
    try {
      vertices = session.surface_path(model, Float64Array.from(from), Float64Array.from(to), RIM_PATH_PREFERENCE);
    } catch {
      return undefined;   // no-vertex-near, not-connected, longer-than-cap: the spline keeps this span
    }
    const chain: Vector[] = Array.from(vertices, (v) => [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]);
    let length = 0;
    for (let at = 1; at < chain.length; at += 1) {
      const [p, q] = [chain[at - 1]!, chain[at]!];
      length += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    }
    const straight = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    return length > straight * DETOUR_RATIO + DETOUR_SLACK_MM ? undefined : chain;
  };
}
