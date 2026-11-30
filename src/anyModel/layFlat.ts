// Copyright (c) Mixo Creative.

import type { Vector } from '@mixo-geocore/host/core/vec3';

/**
 * LAY A MODEL ON ITS LARGEST FLAT FACE - the "Any model" Step 1. Pure: the graph the engine runs, and the turn its
 * answer becomes. No React, no worker, no three.js.
 *
 * Owner, 2026-11-30: "any model should be a generic model without a type, but detect largest face as bottom rim, and
 * support without predefined support zone." Fable and Codex (rounds 21 and 23, `docs/design.md`) chose NO type: the
 * engine's own Orient graph already means "largest flat area down", so this file only names it and reads its pose.
 *
 * THE GRAPH is the engine's tested flat-base graph (geocore `dental/denture/orient_graph.rs`, `flat_base_graph`):
 * `flatRegion` finds near-flat regions ranked by total AREA (mm2, never a face count), `boxFrame` gives them a frame with
 * no arch, and `setBottom` turns the region's outward normal to point DOWN - refusing a region something protrudes past
 * by more than 0.5 mm, which is the flat floor inside a cup rather than a base. It runs through the denture engine only
 * because that is where the graph runner lives; nothing about a denture is used.
 *
 * THE TRAP, named by both reviewers: "largest" is literal. A slender part can lie on its side; an irregular one can pick
 * a face nobody would print on. So the turn is always visible and always one Undo away, never silent.
 */
export const FLAT_BASE_GRAPH = {
  nodes: [
    { id: 'FLAT', kind: 'flatRegion', params: {}, inputs: {} },
    { id: 'FR', kind: 'boxFrame', params: {}, inputs: { base: 'FLAT' } },
    { id: 'POSE', kind: 'setBottom', params: {}, inputs: { base: 'FLAT', frame: 'FR' } },
  ],
  outputs: { frame: 'FR', pose: 'POSE' },
} as const;

/**
 * An Any model card's Auto-gen in steps, for its percentage: lay flat, then place. The dental card counts its engine
 * steps the same way (`autoGen/pipeline.ts` `AUTOGEN_STEPS`); neither job reports a fraction of its own.
 */
export const ANY_RUN_STEPS = 2;

/** The engine's answer, reduced to what a turn needs: the pose, and how good a base the face is. */
export type FlatBase =
  | {
    readonly kind: 'flat';
    /** The model's own directions (file frame) that should end up pointing up, along X, and along Z. */
    readonly up: Vector; readonly lean: Vector; readonly across: Vector;
    /** The base face's area, mm2, and how far anything reaches past its plane, mm (0 for a true base). */
    readonly areaMm2: number; readonly protrusionMm: number;
    /** The model's triangles that make that face (its own order): what the Lay flat preview tints before the turn. */
    readonly faces: readonly number[];
  }
  /** No flat area qualified, or the largest one was not a base; the engine's code says which. */
  | { readonly kind: 'refused'; readonly code: string };

const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vector): Vector => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 0 ? [v[0] / length, v[1] / length, v[2] / length] : v;
};

/**
 * The model rotation (XYZ Euler, radians - `core/conventions.ts`) that turns `up` to +Y and `lean` to +X.
 *
 * The rows of the rotation matrix are the model's own axes in world order: X <- lean, Y <- up, Z <- lean x up, so the
 * frame is right-handed whatever `across` the engine sent (only its sign could differ). `lean` is first made exactly
 * perpendicular to `up`, because a frame that is off by a rounding error turns into an Euler angle that is not.
 * The Euler decomposition is three.js's own for order XYZ (`Euler.setFromRotationMatrix`), written out because three.js
 * stays in the view layer (`threeBoundary.test.ts`).
 */
export function rotationFromPose(pose: { up: Vector; lean: Vector }): Vector {
  const y = unit(pose.up);
  const leanOff = pose.lean;
  const x = unit([leanOff[0] - y[0] * dot(leanOff, y), leanOff[1] - y[1] * dot(leanOff, y), leanOff[2] - y[2] * dot(leanOff, y)]);
  const z = cross(x, y);
  // Rows of R: R maps a model vector v to (x.v, y.v, z.v).
  const [m11, m12, m13] = x;
  const [, m22, m23] = y;
  const [, m32, m33] = z;
  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ry, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ry, 0];
}
