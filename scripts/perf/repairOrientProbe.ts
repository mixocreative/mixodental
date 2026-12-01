// Copyright (c) Mixo Creative.

/*
 * DOES THE EXISTING REPAIR LET A REFUSED ALIGNER ORIENT? Evidence for reopening design.md's cut "step 9" (repair).
 *
 * `orientFailProbe.ts` found 4 of the 16 local aligner scans refused as `non-manifold-or-degenerate-mesh`: one part each,
 * exactly 2 bad edges. geocore already ships the repair (`host/core/repairMesh.ts`: weld, collapsed triangles, the
 * non-manifold split, winding, fill) - only the app's press is cut. This runs it with no hole filling (0 mm: every scan
 * here is closed) and orients before and after, for EVERY scan, so a repair that would make a good scan worse shows too.
 * Scans are named by content hash only (file names mean nothing here).
 *
 * Run: npx vite-node --script scripts/perf/repairOrientProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { nodeEngine, parseStl, useNodeEngine } from '../node-engine';
import { orientDentalAligner } from '@mixo-geocore/host/dental/dentalOrient';
import { repairMesh } from '@mixo-geocore/host/core/repairMesh';
import { removeDegenerateTriangles } from '@mixo-geocore/host/core/removeDegenerate';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

useNodeEngine();
const PROFILE = 'reference-aligner';
/** A small fill for the retry: a split's own open loop is a few triangle edges long, far under this. */
const FILL_RETRY_MM = 2;
const scans: string[] = [resolve('docs/dental-reference/reference-aligner.stl'), ...(sampleScans('aligner') as string[])];
const outcomeOf = (mesh: { positions: Float32Array; indices: Uint32Array }): string => {
  const answer = orientDentalAligner(mesh, PROFILE);
  return answer.kind === 'oriented' ? 'oriented' : `failed: ${answer.reason}`;
};
/*
 * MEMORY: `REPAIR_MEMORY=<hash>` runs that one scan alone and prints the process memory after import + orient and after
 * the repair. WebAssembly memory only grows, so in a fresh process the second figure minus the first is the repair's own
 * high-water mark - the number design.md's proposal needs (the 4x peak there was quoted for import-time repair).
 */
const memoryOnly = process.env.REPAIR_MEMORY;
const mb = (): number => Math.round((process.memoryUsage().rss) / 1048576);
let fixed = 0;
let worse = 0;
for (const path of scans) {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  if (memoryOnly) {
    if (print !== memoryOnly) continue;
    const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
    outcomeOf(mesh);
    const imported = mb();
    // `CLEAN=collapsed`: only the collapsed-triangle step the app's `drop-collapsed` worker job runs (round 33).
    const changed = process.env.CLEAN === 'collapsed'
      ? removeDegenerateTriangles(nodeEngine as never, mesh.positions, mesh.indices).indices.length !== mesh.indices.length
      : repairMesh(nodeEngine as never, mesh.positions, mesh.indices, 0).changed;
    console.log(JSON.stringify({ scan: print, fileMb: Math.round(bytes.byteLength / 1048576), triangles: mesh.indices.length / 3, rssAfterOrientMb: imported, rssAfterRepairMb: mb(), changed }));
    continue;
  }
  const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
  const before = outcomeOf(mesh);
  const started = performance.now();
  const repaired = repairMesh(nodeEngine as never, mesh.positions, mesh.indices, 0);
  const ms = Math.round(performance.now() - started);
  let after = repaired.ok ? outcomeOf({ positions: repaired.positions, indices: repaired.indices }) : `repair refused: ${repaired.reason}`;
  // Still refused after a repair that changed it: the split can leave small open loops, which 0 mm does not fill.
  // Try once more with a small fill, and say so in the result.
  if (repaired.changed && after.includes('non-manifold') && repaired.after.boundaryLoops > 0) {
    const filled = repairMesh(nodeEngine as never, mesh.positions, mesh.indices, FILL_RETRY_MM);
    const loops = filled.fills.map((f) => `${f.filled ? 'filled' : f.reason}`).join('/');
    after = `${after}; ${repaired.after.boundaryLoops} open loops; with ${FILL_RETRY_MM} mm fill (${loops}): ${
      filled.ok ? outcomeOf({ positions: filled.positions, indices: filled.indices }) : `refused: ${filled.reason}`}`;
  }
  if (before !== 'oriented' && after === 'oriented') fixed += 1;
  if (before === 'oriented' && after !== 'oriented') worse += 1;
  console.log(JSON.stringify({
    scan: path.includes('dental-reference') ? 'reference' : print,
    before,
    after,
    changed: repaired.changed,
    triangles: [mesh.indices.length / 3, repaired.indices.length / 3],
    nonManifoldEdges: [repaired.before.nonManifoldEdges, repaired.after.nonManifoldEdges],
    repairMs: ms,
  }));
}
if (!memoryOnly) console.log(`SUMMARY ${scans.length} scans: repair let ${fixed} orient that did not; made ${worse} worse`);
