// Copyright (c) Mixo Creative.

/*
 * IS sharpAngleDeg 69 SAFE ALL THE WAY TO SUPPORTS? The follow-up round 30 left (docs/design.md, "Round 30"): at 69 the 2
 * `no-trim` aligners orient and no scan that orients today stops - but "orients" is not "same print angle, same area, same
 * tips". This runs the review CLI's whole flow (`pickPrintAngle`, then `buildDentalReview`) on every sample aligner under
 * an in-process copy of Generic (today 60) and one at 69, and prints both per scan. Nothing is saved; evidence only.
 * Scans are named by content hash only (file names mean nothing here).
 *
 * Run: npx vite-node --script scripts/perf/sharpAngleReviewProbe.ts
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { parseStl, useNodeEngine } from '../node-engine';
import { registerAlignerProfile } from '@mixo-geocore/host/dental/registerProfile';
import { buildDentalReview, pickPrintAngle } from '../dental-region-review/build';
import { alignerRules } from '../../typelab/profileSelect';
// @ts-expect-error - a plain .mjs module with no type declarations
import { sampleScans } from '../samples.mjs';

useNodeEngine();
const typeFile = JSON.parse(readFileSync(resolve('types/aligner/aligner-generic.20261130-095551.type.json'), 'utf8'));
const base = typeFile.profile as { thresholds: Record<string, number> } & Record<string, unknown>;
const variant = (id: string, sharpAngleDeg: number): string => {
  registerAlignerProfile(JSON.stringify({ ...base, id, name: { en: id, ja: id, 'zh-Hant': id },
    thresholds: { ...base.thresholds, sharpAngleDeg } }));
  return id;
};
const TODAY = variant('probe-sharp-today', base.thresholds.sharpAngleDeg!);
const PROPOSED = variant('probe-sharp-69', 69);

function run(mesh: TriangleMesh, profile: string): string {
  const angle = pickPrintAngle(mesh, profile);
  const review = buildDentalReview(mesh, angle.kind === 'angle' ? angle.rotation : undefined, alignerRules() as never, profile);
  const tilt = angle.kind === 'angle' ? `angle #${angle.index}${angle.confirmed ? ' confirmed' : ''}` : `angle: ${angle.reason}`;
  if (review.kind !== 'proposal') return `${tilt}; ${review.reason}`;
  const area = review.region.allowedFaces.reduce((n, on) => n + (on ? 1 : 0), 0);
  return `${tilt}; area ${area}; ${review.placement.points.length} tips; ${review.supports.components.length} supports; ${
    review.supports.leftOut?.length ?? 0} left out`;
}

let same = 0;
let differ = 0;
for (const path of sampleScans('aligner') as string[]) {
  const bytes = readFileSync(path);
  const print = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, `${print}.stl`);
  const [today, proposed] = [run(mesh, TODAY), run(mesh, PROPOSED)];
  if (today === proposed) same += 1; else differ += 1;
  console.log(JSON.stringify(today === proposed ? { scan: print, both: today } : { scan: print, today, at69: proposed }));
}
console.log(`SUMMARY: ${same} identical, ${differ} differ`);
