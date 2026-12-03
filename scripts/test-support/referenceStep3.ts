import { readFileSync } from 'node:fs';
import { proposeDentalSupportRegion } from '@mixo-geocore/host/dental/dentalRegion';
import type { DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import type { SupportJob } from '@mixo-geocore/host/core/jobs';
import type { SupportPoint } from '@mixo-geocore/host/core/analysis/types';
import { defaultSupportSettings, type LiveSupportSettings } from '@mixo-geocore/host/core/supports/settings';
import { filterDentalPlacement } from '@mixo-geocore/host/dental/placement';
import { dentalStructureOf, dentalSupportSettings } from '../../src/dental/supportPreset';
import { parseStl } from '../node-engine';
import { REFERENCE_PROFILE, referenceTuning } from './referenceProfile';

/*
 * The reference aligner as a Step 3 unit, for the live-update bench (`scripts/perf/live-engine.ts`)
 * and the lift tests: region proposal, dental placement, the profile's Step 3 settings. A job's
 * frame puts the lowest point `liftHeight` above the plate, as a generate does.
 */

const bytes = readFileSync('docs/dental-reference/reference-aligner.stl');
export const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const region = proposeDentalSupportRegion(mesh, referenceTuning, REFERENCE_PROFILE);
if (region.kind !== 'proposal') throw new Error(`aligner region ${region.reason}`);
export const dental: DentalPolicy = {
  kind: 'two-contour', profileId: REFERENCE_PROFILE, region, stamps: [], tuning: referenceTuning, structure: dentalStructureOf(REFERENCE_PROFILE),
  rim: {
    boundaryKind: 'projection-fallback', points: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]), openingDirection: [0, 1, 0],
    centroid: [0, 0, 0], tangent: [1, 0, 0], bitangent: [0, 0, 1], visibilityMask: new Uint8Array([0]),
    visibilityResolution: 1, visibilityMin: [-1, -1], visibilityMax: [1, 1],
  },
} as DentalPolicy;
const still = { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] };
const empty = { points: [], regions: [], contactPositions: new Float32Array(), contactNormals: new Float32Array() };
export const placed = filterDentalPlacement({ mesh, orientation: still, settings: { overhangAngleDegrees: 45, spacing: 4, edgeInset: 0, sharpEdgeAngleDegrees: 45, includeIslands: false }, dental }, empty);
let lowest = Infinity;
for (let at = 1; at < mesh.positions.length; at += 3) lowest = Math.min(lowest, mesh.positions[at]!);
/** The profile's Step 3 settings (lift 3.5 mm). */
export const base = dentalSupportSettings(REFERENCE_PROFILE, defaultSupportSettings);

/** A fresh generate's job: the frame places the lowest point `liftHeight` above the plate. */
export const jobAt = (settings: LiveSupportSettings, mode: SupportJob['mode'] = 'preview'): SupportJob => ({
  mesh, dental, frame: { position: [0, settings.liftHeight - lowest, 0], rotation: [0, 0, 0] }, settings,
  contacts: { points: placed.points, manual: [], deleted: [], zones: [], contactSettings: {} }, labelText: 'X', mode,
});

/**
 * A hand-placed tip 1.5-3 mm from automatic tip `index`, facing within ~25 degrees of it: a triangle centroid, so it
 * is ON the surface the way a click's ray hit is. For perf:check's warm add / move / remove rows (round 42 step 5).
 * Throws rather than return a spot off the model, which would time a refusal instead of an add.
 */
export function spotNear(index: number): SupportPoint {
  const from = placed.points[index];
  if (!from) throw new Error(`no automatic tip ${index}`);
  const { positions: p, indices } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3];
    const centre: [number, number, number] = [(p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3];
    const distance = Math.hypot(centre[0] - from.position[0], centre[1] - from.position[1], centre[2] - from.position[2]);
    if (distance < 1.5 || distance > 3) continue;
    const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (length === 0) continue;
    const normal: [number, number, number] = [n[0]! / length, n[1]! / length, n[2]! / length];
    if (normal[0] * from.normal[0] + normal[1] * from.normal[1] + normal[2] * from.normal[2] < 0.9) continue;
    return { id: `manual-bench-${index}`, regionId: -1, position: centre, normal, source: 'interior' };
  }
  throw new Error(`no surface spot 1.5-3 mm from automatic tip ${index}`);
}

/**
 * The job after a lift change from `generatedAt` (what `liftCommands` stores): the generation frame
 * stays, the plate moves in it by the change.
 */
export const liftedJob = (settings: LiveSupportSettings, generatedAt: LiveSupportSettings, mode: SupportJob['mode'] = 'preview'): SupportJob => {
  const job = jobAt({ ...settings, liftHeight: generatedAt.liftHeight }, mode);
  const plate = generatedAt.liftHeight - settings.liftHeight;
  return { ...job, settings, ...(plate !== 0 ? { plate } : {}) };
};
