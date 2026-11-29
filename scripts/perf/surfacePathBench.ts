/*
 * How long one `surface_path` call takes on the reference aligner (engine a0c0130), measured before the
 * rim drawing calls it per segment while an anchor is dragged. Run: npx vite-node scripts/perf/surfacePathBench.ts
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseStlBytes } from '../../src/workers/stlSession';

const engine = createRequire(import.meta.url)('../../vendor/mixo-geocore/pkg-node/mixo_geometry_wasm.js');
const mesh = parseStlBytes(engine, new Uint8Array(readFileSync('docs/dental-reference/reference-aligner.stl')), 'reference-aligner.stl');
const session = new engine.GeometrySession(0x30000000);
const handle = session.load_mesh(mesh.positions, mesh.indices);
const p = mesh.positions;
const at = (v: number) => Float64Array.of(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!);
const prefer = Float64Array.of(0.5, 30, 0.5, 1000);
const times: number[] = [];
for (const [a, b] of [[0, 500], [1000, 1400], [2000, 2600]] as const) {
  const start = performance.now();
  const path: Uint32Array = session.surface_path(handle, at(a), at(b), prefer);
  times.push(performance.now() - start);
  console.log(`vertices ${a}->${b}: ${path.length} path vertices, ${times.at(-1)!.toFixed(0)} ms`);
}
console.log(`triangles ${mesh.indices.length / 3}, median ${[...times].sort((x, y) => x - y)[1]!.toFixed(0)} ms per call`);
