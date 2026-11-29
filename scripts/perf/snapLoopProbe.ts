/*
 * Does Snap rim find a loop on REAL scans? For each local scan (samples/, read through scripts/samples.mjs, judged by
 * geometry only - never by file name) it finds the FEATURE vertices - on an open edge, or on a crease sharper than the
 * app's angle - which are where an operator would click to take a trim line, asks geocore `edge_loop_near` at up to 12
 * of them with the reach and angle the app uses (`src/dental/rim/meshChain.ts` RIM_PATH_PREFERENCE), and prints how
 * many found a loop and how long each was. Measured 2026-11-29: every local scan is a CLOSED shell (no open edge), so
 * a trim line can only be taken where it is a crease. Run: npx vite-node scripts/perf/snapLoopProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseStlBytes } from '../../src/workers/stlSession';
// @ts-expect-error - plain ESM helper without types
import { sampleCategories, sampleScans } from '../samples.mjs';

const SHARP_DEG = 30;
const REACH_MM = 2;
const engine = createRequire(import.meta.url)('../../vendor/mixo-geocore/pkg-node/mixo_geometry_wasm.js');
const files: string[] = ['docs/dental-reference/reference-aligner.stl',
  ...(sampleCategories() as string[]).flatMap((category) => sampleScans(category) as string[])];

for (const [index, file] of files.entries()) {
  const mesh = parseStlBytes(engine, new Uint8Array(readFileSync(file)), 'scan.stl');
  const session = new engine.GeometrySession(0x30000000);
  const handle = session.load_mesh(mesh.positions, mesh.indices);
  const p = mesh.positions;
  const ix = mesh.indices;
  const normal = (f: number) => {
    const [a, b, c] = [ix[f * 3]!, ix[f * 3 + 1]!, ix[f * 3 + 2]!];
    const u = [p[b * 3]! - p[a * 3]!, p[b * 3 + 1]! - p[a * 3 + 1]!, p[b * 3 + 2]! - p[a * 3 + 2]!];
    const v = [p[c * 3]! - p[a * 3]!, p[c * 3 + 1]! - p[a * 3 + 1]!, p[c * 3 + 2]! - p[a * 3 + 2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    return n.map((x) => x / length);
  };
  // Every edge's faces, keyed by its two vertices.
  const faces = new Map<number, number[]>();
  const count = p.length / 3;
  for (let f = 0; f < ix.length / 3; f += 1) {
    for (let c = 0; c < 3; c += 1) {
      const a = ix[f * 3 + c]!, b = ix[f * 3 + ((c + 1) % 3)]!;
      const key = Math.min(a, b) * count + Math.max(a, b);
      const list = faces.get(key);
      if (list) list.push(f); else faces.set(key, [f]);
    }
  }
  const cos = Math.cos((SHARP_DEG * Math.PI) / 180);
  const feature = new Set<number>();
  for (const [key, list] of faces) {
    const sharp = list.length !== 2 || (() => { const [m, n] = [normal(list[0]!), normal(list[1]!)]; return m[0]! * n[0]! + m[1]! * n[1]! + m[2]! * n[2]! < cos; })();
    if (sharp) { feature.add(Math.floor(key / count)); feature.add(key % count); }
  }
  const candidates = [...feature];
  const tally: Record<string, number> = {};
  const lengths: number[] = [];
  const step = Math.max(1, Math.floor(candidates.length / 12));
  for (let k = 0; k < candidates.length && k / step < 12; k += step) {
    const v = candidates[k]!;
    try {
      const loop: Uint32Array = session.edge_loop_near(handle, Float64Array.of(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!), REACH_MM, SHARP_DEG);
      tally.ok = (tally.ok ?? 0) + 1;
      lengths.push(loop.length);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'unknown';
      tally[code] = (tally[code] ?? 0) + 1;
    }
  }
  console.log(`scan ${index}: ${ix.length / 3} triangles, ${candidates.length} feature vertices, ${JSON.stringify(tally)}, loop vertices ${lengths.join('/') || '-'}`);
  session.free();
}
