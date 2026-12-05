import { MIN_CLOSED_ANCHORS } from '../../core/surfacePath/path';
import type { SurfacePathProblem } from '../../core/surfacePath/validate';

/*
 * Rim define mode's words. Pure, so the sentences can be tested without a browser and the step component
 * holds no wording of its own.
 *
 * `src/core/surfacePath` reports CODES, not sentences, because it is portable and carries no i18n. This is
 * where a code becomes something an operator reads, in their language.
 */

/** What the mode says is wrong with the loop as drawn, as an i18n key. */
export function rimProblemText(problem: SurfacePathProblem): string {
  switch (problem) {
    case 'TOO_FEW_POINTS': return 'A rim needs at least three points.';
    case 'COLLINEAR': return 'These points lie in a line, so they enclose nothing. Place points around the opening.';
    case 'DEGENERATE_AREA': return 'This loop is too thin to hold an area. Place points around the opening, not along one edge.';
    case 'SELF_INTERSECTING': return 'This loop crosses itself, so it has no inside. Move the points that cross.';
  }
}

/**
 * Why Done is off, as an i18n key, or undefined when it is on. In order of what the operator should do
 * next: finish the loop, then fix it, and only then the one thing they cannot do anything about.
 */
export function rimDoneReason(state: {
  dentalRimClosed?: boolean; dentalRimAnchors?: number; dentalRimProblem?: string; dentalKind?: 'aligner' | 'retainer' | 'denture';
}): string | undefined {
  /*
   * A DENTURE RIM MAY STAY OPEN. A lower denture's rim is a U with its ends apart, and detection hands it over
   * that way; closing it would bridge the opening and put rim tips across thin air. Two points make a line.
   * The aligner's rim is always a loop: its engine call (`dental_rim_from_points`) rasterises the inside.
   */
  if (state.dentalKind === 'denture' && !state.dentalRimClosed) {
    if ((state.dentalRimAnchors ?? 0) < 2) return 'Place at least two points along the rim.';
    return state.dentalRimProblem ? rimProblemText(state.dentalRimProblem as SurfacePathProblem) : undefined;
  }
  if (!state.dentalRimClosed) {
    return (state.dentalRimAnchors ?? 0) >= 3
      ? 'Close the loop to finish the rim.'
      : 'Place at least three points, then close the loop.';
  }
  if (state.dentalRimProblem) return rimProblemText(state.dentalRimProblem as SurfacePathProblem);
  // Nothing else stands in the way: engine 61 builds a rim from the drawn points (`drawnRim.ts`).
  return undefined;
}

/**
 * Why Delete point is off, as an i18n key, or undefined when it is on.
 *
 * The second case is the one worth naming. `removeAnchor` REFUSES to take the third anchor out of a
 * closed loop rather than quietly opening it, because a loop silently becoming a line throws away what
 * the operator meant by closing it, with nothing on screen to say that happened. So the refusal is
 * answered here in words, where they are looking, not as a button that does nothing when pressed.
 */
export function rimDeleteReason(state: {
  dentalRimSelected?: number; dentalRimClosed?: boolean; dentalRimAnchors?: number;
}): string | undefined {
  const anchors = state.dentalRimAnchors ?? 0;
  /*
   * A PICK THAT NO LONGER POINTS AT ANYTHING IS NO PICK. The index is into a path the app history can
   * rewrite underneath it - undo an anchor and the one that was picked may be gone - so it is bounds
   * checked here rather than left to fail silently in the handler. A button that does nothing when
   * pressed is the thing this whole control was written to avoid.
   */
  if (state.dentalRimSelected === undefined || state.dentalRimSelected >= anchors) return 'Pick a point first.';
  if (state.dentalRimClosed && anchors - 1 < MIN_CLOSED_ANCHORS) {
    return 'A closed rim needs at least three points. Press Clear to start this rim again.';
  }
  return undefined;
}

/**
 * The mode's badge: what a press will do, in words.
 *
 * ONE SENTENCE, BECAUSE THERE IS ONE TOOL. It used to take the armed tool and say either "click to
 * place" or "drag to move" - two half-truths that depended on a mode the operator had to choose. The
 * target decides now (`rimTarget.ts`), so the sentence depends on the only thing that really changes
 * what a press can do: whether the loop is joined. A closed loop cannot be extended, so it does not
 * offer; an open one is still being drawn, so it leads with that and names its own way to finish.
 */
export function rimBadgeText(closed: boolean, stepOne = false): string {
  if (!closed) return 'Click the model to add points, and the first point to close the loop. Click the line to add one between.';
  // Rim as Step 1 goes on with Next, not Done (cia 2026-12-05, MD-09): the line names only keys this screen draws.
  return stepOne
    ? 'Drag a point to move it. Click the line to add a point. Press Next when the rim fits.'
    : 'Drag a point to move it. Click the line to add a point. Press Done when the rim fits.';
}

/**
 * WHAT TO DO NOW, in the one place the operator is looking: over the viewport, not on a hover tip.
 *
 * The badge used to show the GRAMMAR of the tool and nothing else, while the reason Done was off sat
 * on the disabled button where it is only found by hovering it. So an operator with four points and
 * an open loop was told "click the model to add points" by the badge and nothing at all about the
 * one thing standing between them and finishing. The owner met exactly that on 2026-11-17: *"it is
 * unclear when to close loop, or not, if not how to accept and done"*.
 *
 * This is the deck's own rule about greyed controls (recorded in `mixomesh/port/mixosupports/toolrail/`,
 * where the deck's rail went on 2026-11-18: a disabled thing must
 * say why AND what to do) applied to the one control that had been left out of it. A BLOCKER always
 * wins the line, because it is the next thing to do; with none, the grammar comes back and now ends
 * by naming the way out.
 */
export function rimNowText(state: {
  dentalRimClosed?: boolean; dentalRimAnchors?: number; dentalRimProblem?: string; dentalRimCase?: string; dentalRimSnap?: boolean;
  /** Rim as Step 1 (`isRimStep`): its keys are the Back arrow and Next, not Cancel and Done. */
  stepOne?: boolean;
}): string {
  // Armed, the next click does one thing, and the badge says which - ahead of any blocker, which the snap replaces.
  if (state.dentalRimSnap) return 'Click an edge of the model to take its whole loop. Esc stops.';
  // The detected rim is shown, not drawn on: nothing about points applies yet (docs/EDIT-WORKFLOW-PLAN.md R5).
  if (state.dentalRimCase === 'detected') {
    return state.stepOne
      ? 'Press Next to use the detected rim, or draw the rim by hand to replace it.'
      : 'Draw the rim by hand to replace the detected rim, or press Cancel.';
  }
  return rimDoneReason(state) ?? rimBadgeText(state.dentalRimClosed === true, state.stepOne === true);
}

/**
  * Whether the loop is joined, as a value in its own right.
  *
  * This used to be half of one sentence - "Loop closed, 14 points" - which buried the two facts an
  * operator checks most often in a quiet line of prose. Stitch's refinement of this dock split them into
  * a state and a count, and it was right to: they are read at a glance, over and over, and a sentence is
  * the wrong shape for that. They are now two readouts, in the same label-and-value row the rest of the
  * app reports numbers in.
  */
export function rimLoopText(closed: boolean): string {
  return closed ? 'Closed' : 'Open';
}
