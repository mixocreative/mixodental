import type { DentalRim } from '@mixo-geocore/host/dental/dental';

/*
 * DETECT AGAIN ON A DETECTED RIM RUNS - it is never a greyed key (owner, 2026-11-29, Fable's vote over Codex's
 * "hide it"). It used to be off with "This is the detected rim already", which the owner read as a dead button.
 * Detection is run again on the same model and its rim compared with the one in force; the answer is said in
 * words. Taking a DIFFERENT rim is Step 1's job (it may turn the aligner), so the caller decides what "different"
 * does where it is pressed; this module only says which of the three it is.
 *
 * Today the answer is almost always "same": detection is deterministic for one model and one type. It becomes
 * the useful answer once detection returns every rim loop (docs/EDIT-WORKFLOW-PLAN.md section 7a, step 2) - a
 * project saved before that update then shows a different rim here.
 */

export type RimCheck = 'same' | 'different' | 'none';

/** Points closer than this (mm) count as the same point: detection output is float32, not bit-stable across builds. */
export const SAME_RIM_MM = 0.01;

/** Which of the three answers a fresh detection gives against the rim in force. */
export function compareDetectedRim(current: DentalRim | undefined, found: DentalRim | undefined, toleranceMm = SAME_RIM_MM): RimCheck {
  if (!found) return 'none';
  if (!current || current.points.length !== found.points.length) return 'different';
  for (let at = 0; at < found.points.length; at += 1) {
    if (Math.abs(current.points[at]! - found.points[at]!) > toleranceMm) return 'different';
  }
  return 'same';
}

/**
 * The status line for an answer the caller does not act on further. `drawn`: the rim in force is the operator's
 * drawing (an Edit detour), so "nothing found" keeps THEIR drawing, not a detected rim.
 */
export function rimCheckText(check: RimCheck, drawn = false): string {
  return check === 'same' ? 'Detection found the same rim.'
    : check === 'none' ? (drawn ? 'No rim was found. Your drawing is kept.' : 'Detection found no rim this time. The detected rim is kept.')
    : 'Detection found a different rim. Use Change print angle to take it.';
}
