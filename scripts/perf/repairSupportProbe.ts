// Copyright (c) Mixo Creative.

/*
 * DOES A REPAIRED ALIGNER GET THE SAME SUPPORTS? The last unmeasured question in docs/design.md's round 28 proposal
 * ("repair on refusal only"), asked by round 29 (Fable and Codex both: measure this before reconsidering the repair).
 *
 * Two groups, by content hash (file names mean nothing here):
 * - CHANGED: scans that orient both raw and repaired, but which the repair changed. Raw vs repaired should match -
 *   a repair that moved print angle, area or tips on a good scan is what the proposal must not do.
 * - FIXED: the 3 refused scans the repair lets orient. There is no raw run to compare; the question is only whether
 *   the whole pipeline (print angle, area, tips, build) completes on them like any other aligner.
 * Each run is the app's flow as the review CLI runs it (`buildDentalReview` after `pickPrintAngle`, typelab's rules).
 *
 * Run: npx vite-node --script scripts/perf/repairSupportProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { nodeEngine, parseStl, useNodeEngine } from '../node-engine';
import { repairMesh } from '@mixo-geocore/host/core/repairMesh';
import { removeDegenerateTriangles } from '@mixo-geocore/host/core/removeDegenerate';
import { buildDentalReview, pickPrintAngle } from '../dental-region-review/build';
import { alignerRules } from '../../typelab/profileSelect';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

useNodeEngine();
const PROFILE = 'reference-aligner';
const CHANGED = new Set(['10f40a069c', '76ec63fbbe']);
const FIXED = new Set(['dae3a95d56', '538308737e', '6969105a32']);

function run(mesh: TriangleMesh): string {
  const angle = pickPrintAngle(mesh, PROFILE);
  const review = buildDentalReview(mesh, angle.kind === 'angle' ? angle.rotation : undefined, alignerRules() as never, PROFILE);
  const tilt = angle.kind === 'angle' ? `angle #${angle.index}${angle.confirmed ? ' confirmed' : ''}` : `angle: ${angle.reason}`;
  if (review.kind !== 'proposal') return `${tilt}; ${review.reason}`;
  const areaFaces = review.region.allowedFaces.reduce((n, on) => n + (on ? 1 : 0), 0);
  return `${tilt}; area ${areaFaces} faces; ${review.placement.points.length} tips; ${review.supports.components.length} supports; ${
    review.supports.leftOut?.length ?? 0} left out; ${review.supports.indices.length / 3} support triangles`;
}

for (const path of sampleScans('aligner') as string[]) {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  if (!CHANGED.has(print) && !FIXED.has(print)) continue;
  const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
  // `CLEAN=collapsed`: only the collapsed-triangle step, which is what the app runs on a refusal (round 33).
  const fixedMesh = process.env.CLEAN === 'collapsed'
    ? { positions: mesh.positions, indices: removeDegenerateTriangles(nodeEngine as never, mesh.positions, mesh.indices).indices }
    : (({ positions, indices }) => ({ positions, indices }))(repairMesh(nodeEngine as never, mesh.positions, mesh.indices, 0));
  console.log(JSON.stringify(CHANGED.has(print)
    ? { scan: print, group: 'changed', raw: run(mesh), repaired: run(fixedMesh) }
    : { scan: print, group: 'fixed', repaired: run(fixedMesh) }));
}
