// Copyright (c) Mixo Creative.

/*
 * WHY AN ALIGNER SCAN DOES NOT ORIENT - the reason code and evidence the repo asks for before any fix (geocore
 * boundary rule 7: "a failing scan gets a reason code + evidence BEFORE any fix or retune").
 *
 * `tiltStabilityProbe.ts` found 6 of the 16 local aligner scans orient under neither aligner type. This prints, for every
 * scan, the engine's own answer: oriented or failed, the failure reason it gives, whether it judged the mesh sound, and the
 * mesh's size, triangle count and open edges - enough to tell "the model is broken" from "the detector misread a good
 * model" from "this is not an aligner shape". Scans are named by content hash only (file names mean nothing here).
 * For a several-part file it also orients each part alone, which tells a wrong part pick from a trim miss.
 * Result 2026-11-30 (docs/design.md, under the density result): 4 refusals are 2-edge blemishes in a one-part aligner;
 * the 2 no-trim scans miss on the aligner part itself, not on the part pick.
 *
 * Run: npx vite-node --script scripts/perf/orientFailProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { parseStl, useNodeEngine } from '../node-engine';
import { orientDentalAligner } from '@mixo-geocore/host/dental/dentalOrient';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

useNodeEngine();
const PROFILE = 'reference-aligner';
const scans: string[] = [resolve('docs/dental-reference/reference-aligner.stl'), ...(sampleScans('aligner') as string[])];
const tally = new Map<string, number>();
for (const path of scans) {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
  // Size and open edges from the mesh itself: an edge used by one triangle only is an open boundary.
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let k = 0; k < 3; k += 1) { min[k] = Math.min(min[k]!, mesh.positions[i + k]!); max[k] = Math.max(max[k]!, mesh.positions[i + k]!); }
  }
  const edges = new Map<string, number>();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = mesh.indices[i + k]!;
      const b = mesh.indices[i + ((k + 1) % 3)]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let open = 0;
  let overShared = 0;
  for (const count of edges.values()) { if (count === 1) open += 1; else if (count > 2) overShared += 1; }
  // Zero-area triangles: the other half of the engine's "non-manifold-or-degenerate" refusal.
  let degenerate = 0;
  const p = mesh.positions;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i]! * 3, mesh.indices[i + 1]! * 3, mesh.indices[i + 2]! * 3];
    const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    if (Math.hypot(cross[0]!, cross[1]!, cross[2]!) < 1e-12) degenerate += 1;
  }
  // The engine orients only the aligner PART of a several-part file (geocore `aligner_parts.rs`), and refuses that part
  // on ANY zero-area face or edge not on exactly two faces (`edge_topology.rs` Context::build). So: which part holds
  // each defect - the largest one (the aligner, as a stand-in for the engine's pick) or another?
  const root = Array.from({ length: mesh.positions.length / 3 }, (_, i) => i);
  const find = (x: number): number => { while (root[x] !== x) { root[x] = root[root[x]!]!; x = root[x]!; } return x; };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = find(mesh.indices[i]!);
    root[find(mesh.indices[i + 1]!)] = a;
    root[find(mesh.indices[i + 2]!)] = a;
  }
  const partSize = new Map<number, number>();
  for (let i = 0; i < mesh.indices.length; i += 3) { const r = find(mesh.indices[i]!); partSize.set(r, (partSize.get(r) ?? 0) + 1); }
  const largest = [...partSize].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
  let defectsInLargest = 0;
  for (const [key, count] of edges) {
    if (count !== 2 && find(Number(key.split(',')[0])) === largest) defectsInLargest += 1;
  }
  const answer = orientDentalAligner(mesh, PROFILE);
  const outcome = answer.kind === 'oriented' ? (answer.rotation ? 'oriented' : 'oriented, no pose') : `failed: ${answer.reason}`;
  tally.set(outcome, (tally.get(outcome) ?? 0) + 1);
  // A several-part file: orient EACH part on its own, to tell "the engine picked the wrong part" (another part orients)
  // from "the aligner part itself has no trim" (none does). Parts under 100 triangles are debris and skipped.
  const perPart: string[] = [];
  if (partSize.size > 1) {
    for (const [part, size] of [...partSize].sort((x, y) => y[1] - x[1])) {
      if (size < 100) continue;
      const remap = new Map<number, number>();
      const indices: number[] = [];
      const positions: number[] = [];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        if (find(mesh.indices[i]!) !== part) continue;
        for (let k = 0; k < 3; k += 1) {
          const v = mesh.indices[i + k]!;
          if (!remap.has(v)) { remap.set(v, positions.length / 3); positions.push(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!); }
          indices.push(remap.get(v)!);
        }
      }
      const own = orientDentalAligner({ positions: new Float32Array(positions), indices: new Uint32Array(indices) }, PROFILE);
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k += 1) { lo[k] = Math.min(lo[k]!, positions[i + k]!); hi[k] = Math.max(hi[k]!, positions[i + k]!); }
      const mm = hi.map((v, k) => Math.round((v - lo[k]!) * 10) / 10).join('x');
      perPart.push(`${size} tris ${mm} mm: ${own.kind === 'oriented' ? 'oriented' : `failed: ${own.reason}`}`);
    }
  }
  console.log(JSON.stringify({
    scan: path.includes('dental-reference') ? 'reference' : print,
    outcome,
    meshOk: answer.meshOk,
    sizeMm: max.map((v, k) => Math.round((v - min[k]!) * 10) / 10),
    triangles: mesh.indices.length / 3,
    openEdges: open,
    edgesOnMoreThanTwo: overShared,
    zeroAreaTriangles: degenerate,
    parts: partSize.size,
    badEdgesInLargestPart: defectsInLargest,
    ...(perPart.length > 0 ? { eachPartAlone: perPart } : {}),
  }));
}
console.log(`SUMMARY ${scans.length} scans: ${[...tally].map(([outcome, n]) => `${n} ${outcome}`).join('; ')}`);
