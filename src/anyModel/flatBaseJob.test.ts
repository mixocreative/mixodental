import { describe, expect, it } from 'vitest';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import { useNodeEngine } from '../../scripts/node-engine';
import { orientGraphDigest } from '@mixo-geocore/host/dental/orientGraph';
import { flatBase } from './flatBaseJob';
import { rotationFromPose } from './layFlat';

/*
 * THE REAL ENGINE, on a slab the engine's own test uses the shape of: 40 x 20 mm big faces, 6 mm thick. Its largest flat
 * area is a big face, so laid flat it must stand 6 mm tall - whichever way it arrived. The slab is built tipped so that a
 * big face points ALONG +X (it stands on a thin 6 x 20 edge), which is the case "Lay flat" exists for.
 */
useNodeEngine();

/** A box of half-sizes hx, hy, hz with each face split into strips, corners shared by position, outward winding. */
function box(hx: number, hy: number, hz: number): { positions: Float32Array; indices: Uint32Array } {
  const positions: number[] = [];
  const indices: number[] = [];
  const index = new Map<string, number>();
  const vertex = (p: Vector) => {
    const key = p.map((v) => v.toFixed(4)).join(',');
    let at = index.get(key);
    if (at === undefined) { at = positions.length / 3; positions.push(...p); index.set(key, at); }
    return at;
  };
  const strips = 8;
  // Each face: an origin corner and two edge vectors, wound so (u x v) points outward.
  const faces: [Vector, Vector, Vector][] = [
    [[hx, -hy, -hz], [0, 2 * hy, 0], [0, 0, 2 * hz]], [[-hx, -hy, hz], [0, 2 * hy, 0], [0, 0, -2 * hz]],
    [[-hx, hy, -hz], [0, 0, 2 * hz], [2 * hx, 0, 0]], [[-hx, -hy, hz], [0, 0, -2 * hz], [2 * hx, 0, 0]],
    [[-hx, -hy, hz], [2 * hx, 0, 0], [0, 2 * hy, 0]], [[hx, -hy, -hz], [-2 * hx, 0, 0], [0, 2 * hy, 0]],
  ];
  for (const [o, u, v] of faces) {
    for (let i = 0; i < strips; i += 1) {
      for (let j = 0; j < strips; j += 1) {
        const at = (a: number, b: number): Vector => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
        const [p00, p10, p11, p01] = [at(i / strips, j / strips), at((i + 1) / strips, j / strips), at((i + 1) / strips, (j + 1) / strips), at(i / strips, (j + 1) / strips)].map(vertex);
        indices.push(p00!, p10!, p11!, p00!, p11!, p01!);
      }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** The height of a mesh after an XYZ Euler rotation (three.js order: R = Rx * Ry * Rz). */
/** A face's unit normal, from its three corners. */
function faceNormal(mesh: { positions: Float32Array; indices: Uint32Array }, face: number): Vector {
  const at = (k: number) => [0, 1, 2].map((axis) => mesh.positions[mesh.indices[face * 3 + k]! * 3 + axis]!);
  const [a, b, c] = [at(0), at(1), at(2)];
  const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  const n: Vector = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}

function heightAfter(mesh: { positions: Float32Array }, rotation: Vector): number {
  const [a, b, c] = rotation;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    let [x, y, z] = [mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!];
    [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
    [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
    [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return high - low;
}

describe('laying a model on its largest flat face, on the real engine', () => {
  it('finds the big face of a slab standing on its edge and lays it flat - 6 mm tall', () => {
    // 6 mm along X, 20 along Y, 40 along Z: it stands 20 mm tall on a thin face, big faces pointing along X.
    const slab = box(3, 10, 20);
    expect(heightAfter(slab, [0, 0, 0])).toBeCloseTo(20, 3);
    const base = flatBase(slab);
    expect(base.kind).toBe('flat');
    if (base.kind !== 'flat') return;
    expect(base.areaMm2).toBeGreaterThan(700);
    expect(heightAfter(slab, rotationFromPose(base))).toBeCloseTo(6, 3);
    // The faces the preview tints are the big face's own, all pointing along X (round 33, A).
    expect(base.faces.length).toBeGreaterThan(0);
    for (const face of base.faces) expect(Math.abs(faceNormal(slab, face)[0])).toBeCloseTo(1, 6);
  });

  it('puts the engine graph slot back, so no later job runs the flat-base graph by surprise', () => {
    flatBase(box(3, 10, 20));
    expect(orientGraphDigest()).toBe('default');
  });
});
