// Copyright (c) Mixo Creative.

import { defaultProfileId, type DentalKind } from '@mixo-geocore/host/dental/dentalKind';
import { shippedCategory } from './typesReady';

/**
 * WHICH TYPE NEW WORK STARTS ON, decided here rather than by the engine's built-in default.
 *
 * Owner, 2026-11-30: one aligner profile, named "Generic". It is the saved type `aligner-generic` - a copy of the
 * engine's built-in `reference-aligner` (support density 1), renamed, because the built-in cannot be renamed from this
 * repo. The owner first asked for density 1.5 (`aligner-density-1-5`, the fit's winner: 94.3% of his hand-supported
 * areas against 89.6%), but the full walk then showed that at 1.5 the reference aligner has NO stable print angle -
 * every tilt breaks "Supports would cross the model" - and the fit never scores print angle. Fable and Codex both voted
 * (round 22, `docs/design.md`): density 1, with 1.5 to follow only if a check over all 16 scans showed its print angle
 * holds. It did not (`scripts/perf/tiltStabilityProbe.ts`, 2026-11-30): a stable band on 10/16 at density 1, 7/16 at 1.5.
 *
 * NOT OFFERED, NOT REMOVED: a project saved on the built-in or on 1.5 still opens on it, and the picker still shows the
 * one a model already carries - they are only no longer offered for new work. If `aligner-generic` ever fails to load,
 * the default falls back to the engine's own, so the app never points at a type that is not there.
 */
export const ALIGNER_TYPE_ID = 'aligner-generic';

/** Types kept for opening older work and not offered for new work, each with why. */
export const NOT_OFFERED: ReadonlyMap<string, string> = new Map([
  ['reference-aligner', 'the engine built-in; the saved "Generic" is its renamed copy'],
  ['aligner-density-1-5', 'density 1.5 loses the stable print angle on 3 of the 10 scans density 1 keeps it on (tiltStabilityProbe.ts)'],
]);

/** The type a new model of this kind starts on. */
export const appDefaultProfile = (kind: DentalKind): string =>
  kind === 'aligner' && shippedCategory(ALIGNER_TYPE_ID) === 'aligner' ? ALIGNER_TYPE_ID : defaultProfileId(kind);

/** Whether a type is offered in a picker: one not offered is listed only on the model that already carries it. */
export const offeredType = (id: string, current: string | undefined): boolean => !NOT_OFFERED.has(id) || id === current;
