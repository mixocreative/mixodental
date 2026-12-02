// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the order of a dental job's steps, which numbers a step's title ("Print angle · 2 / 4") and orders a deck
 * card's stage marks. ONE list for both, so the card and the flow cannot count differently (Fable, round 38).
 *
 * RIM IS STEP 1 OF AN ALIGNER (owner, 2026-12-02: "maybe the rim should be a seperate step than the orientation? Is this
 * logical?"; Fable B, Codex B, `docs/design.md` round 38). The engine finds the rim, takes the pose from it and cuts the
 * area along it, so that is the order. A rim that is detected cleanly passes on its own - an ordinary file still opens on
 * Print angle, which therefore reads "2 / 4" - and the rim step is landed on only when no rim is found or its mark is
 * pressed. A denture keeps its two steps: its rim is drawn after its print angle, as an edit, not a step.
 */
export type FlowStep = 'rim' | 'angle' | 'area' | 'supports';

/** An aligner's (and a retainer's) steps, in order. */
export const ALIGNER_STEPS: readonly FlowStep[] = ['rim', 'angle', 'area', 'supports'];
/** A denture's steps, in order. */
export const DENTURE_STEPS: readonly FlowStep[] = ['angle', 'supports'];

/** Where `step` sits in its job: 1-based, and of how many. A step the job does not have answers undefined. */
export function stepNumber(step: FlowStep, denture: boolean): { at: number; of: number } | undefined {
  const steps = denture ? DENTURE_STEPS : ALIGNER_STEPS;
  const index = steps.indexOf(step);
  return index < 0 ? undefined : { at: index + 1, of: steps.length };
}
