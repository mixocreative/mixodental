import { describe, expect, it } from 'vitest';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import { rotationFromPose } from './layFlat';

/** A vector turned by an XYZ Euler rotation the way three.js applies one: R = Rx * Ry * Rz. */
function turn(rotation: Vector, v: Vector): Vector {
  const [a, b, c] = rotation;
  const rz = (p: Vector): Vector => [p[0] * Math.cos(c) - p[1] * Math.sin(c), p[0] * Math.sin(c) + p[1] * Math.cos(c), p[2]];
  const ry = (p: Vector): Vector => [p[0] * Math.cos(b) + p[2] * Math.sin(b), p[1], -p[0] * Math.sin(b) + p[2] * Math.cos(b)];
  const rx = (p: Vector): Vector => [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)];
  return rx(ry(rz(v)));
}
const close = (a: Vector, b: Vector) => a.forEach((value, i) => expect(value).toBeCloseTo(b[i]!, 6));

describe('the turn that lays a model on its flat face', () => {
  /*
   * THE PROPERTY THAT MATTERS, on poses from every side: whatever direction the engine says is the model's up ends up
   * pointing at +Y (the plate is below), and its lean along +X. If the Euler decomposition were written for the wrong
   * order, these would come out turned the wrong way - which a model on screen would show, and a number would not.
   */
  const poses: { up: Vector; lean: Vector }[] = [
    { up: [0, 1, 0], lean: [1, 0, 0] },
    { up: [0, -1, 0], lean: [1, 0, 0] },
    { up: [0, 0, 1], lean: [1, 0, 0] },
    { up: [1, 0, 0], lean: [0, 0, 1] },
    { up: [0.3, -0.8, 0.52], lean: [0.95, 0.31, 0.0] },
    { up: [-0.6, 0.1, -0.79], lean: [0.0, 1, 0] },
  ];
  for (const pose of poses) {
    it(`turns up ${pose.up.join(',')} to +Y`, () => {
      const rotation = rotationFromPose(pose);
      const length = Math.hypot(...pose.up);
      close(turn(rotation, [pose.up[0] / length, pose.up[1] / length, pose.up[2] / length]), [0, 1, 0]);
      // The lean keeps only the part of it that lies along up (it is made perpendicular first); the rest points +X.
      const lean = turn(rotation, pose.lean);
      const along = (pose.lean[0] * pose.up[0] + pose.lean[1] * pose.up[1] + pose.lean[2] * pose.up[2]) / length;
      expect(lean[1]).toBeCloseTo(along, 6);
      expect(lean[2]).toBeCloseTo(0, 6);
      expect(lean[0]).toBeGreaterThan(0);
    });
  }

  it('leaves an already-flat model as it is', () => {
    close(rotationFromPose({ up: [0, 1, 0], lean: [1, 0, 0] }), [0, 0, 0]);
  });
});
