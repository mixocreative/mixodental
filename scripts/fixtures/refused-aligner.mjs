// Copyright (c) Mixo Creative.

/*
 * A REFUSED ALIGNER, MADE AT RUN TIME FROM THE REFERENCE (not a committed copy: the reference is 18 MB). One extra
 * triangle is appended on an existing edge, so that edge sits on THREE faces - the blemish the 4 refused local scans
 * carry (`docs/design.md`, "Why those 6 do not orient"). The engine refuses it as `non-manifold-or-degenerate-mesh`;
 * geocore's repair splits the edge and the model orients again. Used by the walk's repair check and its probe.
 *
 * Binary STL only (the reference is binary): 80-byte header, u32 count, then 50 bytes per triangle.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function refusedAlignerBytes(root = process.cwd()) {
  const bytes = readFileSync(resolve(root, 'docs/dental-reference/reference-aligner.stl'));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (bytes.byteLength !== 84 + count * 50) throw new Error('reference-aligner.stl is not a binary STL');
  const out = Buffer.alloc(bytes.byteLength + 50);
  bytes.copy(out);
  const o = new DataView(out.buffer, out.byteOffset, out.byteLength);
  o.setUint32(80, count + 1, true);
  /*
   * THE REAL SCANS' BLEMISH, COPIED BY SHAPE: a COLLAPSED triangle (a, b, a) - one corner repeated - lying on an existing
   * edge a-b, which then counts a phantom face (read from a refused local scan's structure, 2026-12-01; no geometry of
   * it is used). Tried first and NOT refused: a raised fin, a midpoint sliver and an exact duplicate - the engine's
   * part split takes each off as its own piece and the aligner still orients.
   */
  const at = (k) => 84 + 12 + k * 4; // triangle 0: 12 bytes of normal, then 9 floats
  const corner = (c) => [0, 1, 2].map((axis) => o.getFloat32(at(c * 3 + axis), true));
  const [a, b] = [corner(0), corner(1)];
  const fin = a;
  const base = 84 + count * 50;
  [0, 0, 0, ...a, ...b, ...fin].forEach((value, k) => o.setFloat32(base + k * 4, value, true));
  o.setUint16(base + 48, 0, true);
  return out;
}
