// Copyright (c) Mixo Creative.

/*
 * DOES AN ALIGNER TYPE KEEP A STABLE PRINT ANGLE? - the check round 22 set before density 1.5 may become the single
 * aligner profile (docs/design.md, round 22; types/README.md).
 *
 * The walk found that on the reference aligner, density 1.5 left Step 1 with "No stable angle" (every scanned tilt broke
 * "Supports would cross the model"), and the fit that chose 1.5 never scores print angle. This runs the print-angle scan
 * the app runs - `scanDentalTilts`, on each scan stood upright by `orientDentalAligner`, with each type's own Step 3
 * numbers (`tiltScanSettings`) - for both types on every local aligner scan, and prints per scan whether a stable band
 * exists, so the switch is decided on all of them rather than on one.
 *
 * Run: npx vite-node --script scripts/perf/tiltStabilityProbe.ts
 * Reads the local real scans under samples/aligner (git-ignored; never named in output - each is its content hash) plus
 * the public reference aligner. Prints JSON lines and a one-line summary.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { parseStl, useNodeEngine } from '../node-engine';
import { orientDentalAligner } from '@mixo-geocore/host/dental/dentalOrient';
import { scanDentalTilts, tiltLabel } from '@mixo-geocore/host/dental/dentalTilt';
import { registerTypes } from '../../src/dentalTypes/typesReady';
import { tiltScanSettings } from '../../src/dental/stages';
import { identityTransform, type PrintUnit } from '../../src/state/project';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

const TYPES = ['aligner-generic', 'aligner-density-1-5'];

useNodeEngine();
// The app reads every type file through Vite; here they are read from disk under the same keys.
const files: Record<string, string> = {};
for (const category of readdirSync('types', { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  for (const name of readdirSync(join('types', category.name)).filter((file) => file.endsWith('.type.json'))) {
    files[`/types/${category.name}/${name}`] = readFileSync(join('types', category.name, name), 'utf8');
  }
}
const loaded = registerTypes(files);
for (const id of TYPES) if (!loaded.loaded.some((type) => type.id === id)) throw new Error(`type ${id} did not load`);

const scans: string[] = [resolve('docs/dental-reference/reference-aligner.stl'), ...(sampleScans('aligner') as string[])];
let stable = { [TYPES[0]!]: 0, [TYPES[1]!]: 0 } as Record<string, number>;
let total = 0;
for (const path of scans) {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
  const unit = { id: print, name: print, source: mesh, transform: identityTransform, settings: {}, manual: [], deleted: [], zones: [], contactSettings: {} } as unknown as PrintUnit;
  const row: Record<string, unknown> = { scan: path.includes('dental-reference') ? 'reference' : print };
  for (const profile of TYPES) {
    const orientation = orientDentalAligner(mesh, profile);
    if (orientation.kind !== 'oriented' || !orientation.rotation) { row[profile] = `not oriented (${orientation.kind})`; continue; }
    const scan = scanDentalTilts(mesh, profile, tiltScanSettings(unit, profile), () => {});
    if (scan.kind !== 'scan') { row[profile] = `no scan (${scan.reason})`; continue; }
    const band = scan.band ? `${tiltLabel(scan.rows[scan.band[0]]!.tiltDeg)}..${tiltLabel(scan.rows[scan.band[1]]!.tiltDeg)}` : null;
    if (band) stable[profile] = (stable[profile] ?? 0) + 1;
    row[profile] = band ? `stable ${band}` : 'NO stable angle';
  }
  total += 1;
  console.log(JSON.stringify(row));
}
console.log(`SUMMARY ${total} scans: stable band - ${TYPES.map((id) => `${id} ${stable[id]}/${total}`).join(', ')}`);
stable = {};
