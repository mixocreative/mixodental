// Copyright (c) Mixo Creative.

/*
 * WHY AN ALIGNER SCAN DOES NOT ORIENT - the reason code and evidence the repo asks for before any fix (geocore
 * boundary rule 7: "a failing scan gets a reason code + evidence BEFORE any fix or retune").
 *
 * `tiltStabilityProbe.ts` found 6 of the 16 local aligner scans orient under neither aligner type. This prints, for every
 * scan, the engine's own answer: oriented or failed, the failure reason it gives, whether it judged the mesh sound, and the
 * mesh's size, triangle count and open edges - enough to tell "the model is broken" from "the detector misread a good
 * model" from "this is not an aligner shape". Scans are named by content hash only (file names mean nothing here).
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
  const answer = orientDentalAligner(mesh, PROFILE);
  const outcome = answer.kind === 'oriented' ? (answer.rotation ? 'oriented' : 'oriented, no pose') : `failed: ${answer.reason}`;
  tally.set(outcome, (tally.get(outcome) ?? 0) + 1);
  console.log(JSON.stringify({
    scan: path.includes('dental-reference') ? 'reference' : print,
    outcome,
    meshOk: answer.meshOk,
    sizeMm: max.map((v, k) => Math.round((v - min[k]!) * 10) / 10),
    triangles: mesh.indices.length / 3,
    openEdges: open,
    edgesOnMoreThanTwo: overShared,
    zeroAreaTriangles: degenerate,
  }));
}
console.log(`SUMMARY ${scans.length} scans: ${[...tally].map(([outcome, n]) => `${n} ${outcome}`).join('; ')}`);
