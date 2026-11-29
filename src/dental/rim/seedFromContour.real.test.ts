import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { proposeDentalOrientation } from '@mixo-geocore/host/dental/dental';
import { proposeDentalSupportRegion } from '@mixo-geocore/host/dental/dentalRegion';
import { withDentalMesh } from '@mixo-geocore/host/dental/dentalEngine';
import type { DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import { parseStl } from '../../../scripts/test-support/rustImport';
import { REFERENCE_PROFILE, referenceTuning } from '../../../scripts/test-support/referenceProfile';
import { nodeEngine } from '../../../scripts/node-engine';
import { faceMaskContourSegments } from '../../components/viewport/faceMaskOverlay';
import { permittedFaces } from '../areaRisk';
import { manualAreaPolicy } from '../manualArea';
import { dentalStructureOf } from '../supportPreset';
import { drawnRim } from './drawnRim';
import { contourLoops, longestClosedLoop } from './contourLoop';
import { snapToLoops } from './snapLoop';
import { seedRimDraft } from './seedFromDetected';

/*
 * WHAT EDIT RIM CAN AND CANNOT DO ON AN ALIGNER WHOSE AREA WAS DETECTED - measured on the public reference aligner for
 * docs/EDIT-WORKFLOW-PLAN.md (the round trip both reviewers asked for, 2026-11-28).
 *
 * 1. Detection's own rim here is a `projection-fallback` boundary whose points sit in one small spot; the line the
 *    operator SEES as the rim is the area's outer outline. Seeding from the former stacked every handle in one place
 *    (the owner's "something small in the middle"); the outline is one closed loop round the whole shell.
 * 2. A DRAWN rim makes a manual-area policy, and that area is only what is painted: Done on any drawing - even one
 *    traced along the detected outline - leaves ZERO permitted faces where detection had thousands. If this test ever
 *    fails on (2), the engine has learnt to turn a drawn rim into an area, and Edit rim's warning is out of date.
 */
const reference = () => {
  const bytes = readFileSync('docs/dental-reference/reference-aligner.stl');
  return parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
};

const IDENTITY = { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] };
const count = (mask: Uint8Array): number => mask.reduce((sum, face) => sum + (face === 1 ? 1 : 0), 0);

/** The largest distance between any two anchors: how much of the model a seed spans. */
const span = (anchors: readonly { position: readonly number[] }[]): number => {
  let widest = 0;
  for (const a of anchors) for (const b of anchors) {
    widest = Math.max(widest, Math.hypot(a.position[0]! - b.position[0]!, a.position[1]! - b.position[1]!, a.position[2]! - b.position[2]!));
  }
  return widest;
};

describe('Edit rim on a detected aligner area (reference aligner)', () => {
  const mesh = reference();
  const orientation = proposeDentalOrientation(mesh, REFERENCE_PROFILE);
  const region = proposeDentalSupportRegion(mesh, referenceTuning, REFERENCE_PROFILE);
  if (orientation.kind !== 'proposal' || region.kind !== 'proposal') throw new Error('the reference aligner must orient and find its area');

  it('seeds from the visible outline round the whole shell, where the fallback rim stacks its handles in one spot', () => {
    expect(orientation.rim.boundaryKind).toBe('projection-fallback');
    const loop = longestClosedLoop(faceMaskContourSegments(mesh, region.outerEdges, nodeEngine as never));
    expect(loop?.lengthMm).toBeGreaterThan(150);
    const fromOutline = seedRimDraft({ points: loop!.points, openingDirection: orientation.rim.openingDirection });
    const fromFallback = seedRimDraft({ points: orientation.rim.points, openingDirection: orientation.rim.openingDirection });
    // The model is 68 mm wide: a seed that follows the rim spans most of it; the fallback's handles sit within a few mm.
    expect(span(fromOutline!.anchors)).toBeGreaterThan(50);
    expect(span(fromFallback!.anchors)).toBeLessThan(5);
  }, 120000);

  it('a drawn rim leaves no permitted area until it is painted - Done replaces a detected area with an empty one', () => {
    const detected = { kind: 'two-contour', profileId: REFERENCE_PROFILE, rim: orientation.rim, region, stamps: [],
      tuning: referenceTuning, structure: dentalStructureOf(REFERENCE_PROFILE) } as DentalPolicy;
    expect(count(permittedFaces(mesh, detected, IDENTITY))).toBeGreaterThan(10000);

    const loop = longestClosedLoop(faceMaskContourSegments(mesh, region.outerEdges, nodeEngine as never))!;
    const path = seedRimDraft({ points: loop.points, openingDirection: orientation.rim.openingDirection })!;
    const outcome = withDentalMesh(mesh, (session, model) => drawnRim(session as never, model, path, REFERENCE_PROFILE));
    expect(outcome.kind).toBe('rim');
    if (outcome.kind !== 'rim') return;
    expect(count(permittedFaces(mesh, manualAreaPolicy(outcome.rim, false, REFERENCE_PROFILE), IDENTITY))).toBe(0);
  }, 120000);

  /*
   * SNAP RIM ON A REAL SCAN takes the detected outline (round 13). The click lands a little off the line, as a person's
   * does; what comes back is the whole loop round the shell, as handles, and Done can build a rim from it.
   */
  it('Snap rim near the detected outline takes the whole loop round the shell, and it builds a rim', () => {
    const loops = [region.outerEdges, region.openingEdges].flatMap((pairs) => contourLoops(faceMaskContourSegments(mesh, pairs, nodeEngine as never)));
    const on = longestClosedLoop(faceMaskContourSegments(mesh, region.outerEdges, nodeEngine as never))!.points;
    const click: [number, number, number] = [on[0]! + 0.3, on[1]! + 0.3, on[2]!];
    const outcome = snapToLoops(loops, click, orientation.rim.openingDirection);
    expect(outcome?.kind).toBe('snapped');
    if (outcome?.kind !== 'snapped') return;
    expect(span(outcome.path.anchors)).toBeGreaterThan(50);
    expect(withDentalMesh(mesh, (session, model) => drawnRim(session as never, model, outcome.path, REFERENCE_PROFILE)).kind).toBe('rim');
  }, 120000);
});
