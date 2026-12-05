// Copyright (c) Mixo Creative.

import type { Stage } from './stageMarks';

/**
 * WHERE A STAGE MARK'S DOOR LEADS, and the one rule it must never break: a door never deletes work without the
 * question that guards it everywhere else.
 *
 * Owner, 2026-11-30: "clicking each of them goes into edit mode of each correspondingly". Fable and Codex agreed
 * (round 19) on the trap: on a card that already has supports, the Print angle is behind Edit's own "change print
 * angle" confirm, because a new angle deletes the supports (`src/state/rotation.ts`). So the doors REUSE the doors the
 * flow already has rather than adding new ones:
 *
 * | stage    | built card                                   | Step 2 work, no supports        | nothing yet                    |
 * |----------|----------------------------------------------|---------------------------------|--------------------------------|
 * | rim      | Edit, then its Edit rim detour               | Step 2, its Back, then Edit rim | draw the rim / Step 1's Edit rim |
 * | angle    | Edit, then its Change print angle (it asks)  | Step 2, then its Back           | Step 1                         |
 * | area     | Edit, then its support-area detour           | Step 2                          | Step 1                         |
 * | supports | Edit                                         | Step 2                          | Step 1                         |
 *
 * THE RIM ROW (round 38): with no rim found, straight to drawing it; with one found, Step 1 opens and its own Edit rim
 * key is pressed once the step stands ready - `startRimDrawing` would start an EMPTY drawing and throw the detected
 * rim away, which no door may do.
 *
 * "Step 2, then its Back" is what the operator would press by hand to get from Step 2 to the angle; it is not a new
 * path, so it asks exactly what that Back asks. Pure, so the table above is a test, not a promise.
 */
export type StageDoor =
  /** The card's ordinary Open (`startItem`): Edit, Step 2 or Step 1 by what the card holds. */
  | { readonly open: 'card' }
  /** Straight to drawing the rim: the batch found none, which is the angle stage's own "to do". */
  | { readonly open: 'rim' }
  /** Open the card, then press this command once the flow is standing on `at`. */
  | { readonly open: 'card'; readonly then: DoorPress };

/** One key the door presses once the flow stands on `at`, and the press after it when the door needs two. */
export interface DoorPress {
  readonly command: 'dental.edit.angle' | 'dental.edit.area' | 'dental.back' | 'dental.rim.enter';
  readonly at: 'review' | 'area' | 'aligner';
  readonly next?: DoorPress;
}

export function stageDoor(stage: Stage, card: { readonly built: boolean; readonly areaHeld: boolean; readonly noRim: boolean }): StageDoor {
  if (card.built) {
    if (stage === 'rim') return { open: 'card', then: { command: 'dental.rim.enter', at: 'review' } };
    if (stage === 'angle') return { open: 'card', then: { command: 'dental.edit.angle', at: 'review' } };
    if (stage === 'area') return { open: 'card', then: { command: 'dental.edit.area', at: 'review' } };
    return { open: 'card' };
  }
  if (card.areaHeld) {
    // Rim goes on past the angle to Edit rim: Back alone left the Rim press standing on the print angle (UX sweep D6).
    if (stage === 'rim') return { open: 'card', then: { command: 'dental.back', at: 'area', next: { command: 'dental.rim.enter', at: 'aligner' } } };
    return stage === 'angle' ? { open: 'card', then: { command: 'dental.back', at: 'area' } } : { open: 'card' };
  }
  if (stage === 'rim') return card.noRim ? { open: 'rim' } : { open: 'card', then: { command: 'dental.rim.enter', at: 'aligner' } };
  // A card from before round 38 has no Rim mark to press, but its Angle door still draws the missing rim.
  return stage === 'angle' && card.noRim ? { open: 'rim' } : { open: 'card' };
}
