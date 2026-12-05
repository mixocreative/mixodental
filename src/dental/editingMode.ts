/*
 * The dental flow as an app mode of the shared editor (mixo-geocore editing/modes.ts): its gestures,
 * keys, status lines and locks, registered here. Importing this module registers it, command rows
 * included (via dentalCommands.ts); the app entry and the test setup import it before the first
 * session is made. The generic Support Edit Mode and zones come from the package.
 *
 * Its parts, split 2026-12-05: dentalSession.ts (the session types and `declare module` fields),
 * dentalReducer.ts (what each event does), dentalPredicates.ts (which step the flow is on) and
 * dentalCommands.ts (the buttons).
 */
import { editGesture, type Gesture } from '@mixo-geocore/editing/gesture';
import { runKey } from '@mixo-geocore/editing/keys';
import { registerEditMode } from '@mixo-geocore/editing/modes';
import type { EditSession } from '@mixo-geocore/editing/session';
import './dentalCommands';
import { area, editing, isRimStep, reviewing, rim } from './dentalPredicates';
import { wordKindOf } from '../denture/jobKind';
import { isDentalEvent, reduceDental } from './dentalReducer';

function areaGesture(session: EditSession): Gesture {
  const brushing = session.tool === 'paint' || session.tool === 'erase';
  return {
    kind: 'dental-area',
    brush: brushing ? { radius: session.dentalRadius, kind: session.tool === 'paint' ? 'allow' : 'erase' } : undefined,
    // Step 2 has no Remove, so a Remove left on in Step 3 does not follow.
    edit: brushing ? undefined : editGesture(session, true),
    notices: session.dentalNotices,
  };
}

function dentalGesture(session: EditSession): Gesture {
  switch (session.dentalStage) {
    case 'aligner': return { kind: 'dental-aligner', phase: session.dentalAligner, proposal: session.dentalProposal, notices: session.dentalNotices, profile: session.dentalProfile };
    case 'rim': return { kind: 'dental-rim', selected: session.dentalRimSelected, notices: session.dentalNotices, rimCase: session.dentalRimCase, snap: session.dentalRimSnap, stepOne: isRimStep({ mode: 'dental', dentalStage: 'rim', dentalEditing: session.dentalEditing, dentalKind: wordKindOf(session.dentalProfile) }) };
    case 'area': return areaGesture(session);
    case 'review': return { kind: 'dental-review', edit: editGesture(session), editing: session.dentalEditing };
  }
}

registerEditMode({
  id: 'dental',
  initial: { dentalStage: 'aligner', dentalProfile: undefined, dentalAligner: 'prompt', dentalNotices: [], dentalProposal: undefined, dentalRadius: 2, dentalFinished: [], dentalUnitId: undefined, dentalRimSelected: undefined, dentalRimSnap: false, dentalEditing: false, dentalRimCase: 'edit' },
  // Paint and Erase are Step 2's own tools: no other mode starts on one.
  tools: ['paint', 'erase'],
  reduce: (state, event, kit) => (isDentalEvent(event) ? reduceDental(state, event, kit) : undefined),
  editsSupports: (s) => s.mode === 'dental' && s.dentalStage === 'review',
  // Tips can be selected in dental Step 2 (its tips, under Select).
  selectsTips: (s) => s.mode === 'dental' && s.dentalStage === 'area',
  gesture: dentalGesture,
  gestureKinds: ['dental-aligner', 'dental-rim', 'dental-area', 'dental-review'],
  // Step 3, and Step 2 under Add or Select, hand the canvas a Support Edit Mode tool.
  canvasGesture: (press) => (press.kind === 'dental-area' ? press.edit ?? press : press.kind === 'dental-review' ? press.edit : undefined),
  gestureStatus: {
    /*
     * STEP 1 HAS TWO PHASES AND SAYS TWO THINGS. A fixed line per gesture kind told the operator to drop a
     * file while the model was already loaded and oriented (app UX review 2026-11-20, finding 2); geocore
     * `gestureStatus` now takes a function of the gesture. Ready reads the badge's own instruction
     * (`stepOneText`), and `kindMessage` gives a denture its line from `kindText`, as for every status.
     */
    'dental-aligner': (press) => (press.kind === 'dental-aligner' && press.phase === 'ready'
      ? 'Review the orientation. Turn the aligner with Free transform if needed.'
      : 'Drop an aligner STL, or choose one. It is oriented automatically; adjust it with Free transform, then press Next.'),
    /*
     * Edit rim says what it is working on: the detected outline, a drawing being made, or a rim to adjust. RIM AS STEP 1
     * NAMES ITS OWN KEYS (cia 2026-12-05, MD-09): its forward key is Next and its way out the Back arrow, so a line that
     * said "press Done" or "or Cancel" there named keys the screen does not draw.
     */
    'dental-rim': (press) => (press.kind !== 'dental-rim'
      ? 'Click along the rim to place points; they land on the model. Close the loop, then press Done. Drag off the model to turn the view.'
      : press.snap ? 'Click an edge of the model to take its whole loop. Esc stops.'
      : press.rimCase === 'detected'
      ? (press.stepOne
        ? 'This rim was detected: its edge is drawn on the model. Press Next to use it, or Draw the rim by hand to replace it.'
        : 'This rim was detected: its edge is drawn on the model. Press Draw the rim by hand to replace it, or Cancel.')
      : press.rimCase === 'edit'
      ? (press.stepOne
        ? 'Drag a point to move the rim; click the line to add one. Press Next when the rim fits.'
        : 'Drag a point to move the rim; click the line to add one. Press Done when the rim fits.')
      : press.stepOne
      ? 'Click along the rim to place points; they land on the model. Close the loop, then press Next. Drag off the model to turn the view.'
      : 'Click along the rim to place points; they land on the model. Close the loop, then press Done. Drag off the model to turn the view.'),
    'dental-area': 'Paint where dental supports may grow, anywhere on the aligner; Erase takes area away. Drag on the model.',
    /*
     * IT NAMES `Export STL`, NOT `OK`, because OK IS NOT ON SCREEN. `dental.finish` is
     * `visible: !flowEndsAtExport()` and `FLOW_END` is `'export'`, so the primary key at this stage
     * is `dental.export`. This line told the operator to press a button that does not exist, in
     * three strings and three languages, from the day that route changed until 2026-11-20 - and it
     * was found by a probe looking for something else entirely, because no walk check reads it.
     * The house rule it breaks: a line that names a control must name one the operator can see.
     */
    // In Edit the keys are Done and Discard changes, so the line names those: Export STL is not on that screen.
    'dental-review': (press) => (press.kind === 'dental-review' && press.editing
      ? 'Move, add or remove supports and change their settings. Press Done to keep your changes, or Discard changes.'
      : 'Review the supports: change the settings, add or delete supports, fix the problems, then press Export STL.'),
  },
  exitStatus: { key: 'Left the aligner on the plate without supports.' },
  // A new dental step starts with its own line: an error or result of the last step does not follow.
  restatesStatus: (previous, next) => next.dentalStage !== previous.dentalStage || next.dentalAligner !== previous.dentalAligner,
  busy: { key: 'Use the dental step controls, or press Esc to go back.' },
  locks: () => true,
  keys: ({ key, ctrl, ui }, { lower, hasSelection }) => {
    // Dental Step 2 has four tools (P, E, A, S); Step 3 reuses the support tools. In both, Delete removes the selection and the first Esc drops it.
    const inArea = area(ui);
    const inReview = reviewing(ui);
    // Rim define mode has no tool keys: it has one tool, and the target under the press decides.
    if (inArea && !ctrl && lower === 'p') return runKey('dental.tool.paint');
    if (inArea && !ctrl && lower === 'e') return runKey('dental.tool.erase');
    if (inArea && !ctrl && lower === 'a') return runKey('dental.tool.add');
    if (inArea && !ctrl && lower === 's') return runKey('dental.tool.select');
    /*
     * Delete in rim define mode takes the picked anchor out, the same key that deletes a selection in the
     * steps either side of it. `keyAction` drops a command that is not enabled, so with no anchor picked
     * this falls through and the key does nothing - which is what the greyed button already says.
     */
    if (rim(ui) && (key === 'Delete' || key === 'Backspace')) return runKey('dental.rim.deletePoint');
    if ((inArea || inReview) && hasSelection && (key === 'Delete' || key === 'Backspace')) return runKey('edit.deleteSelection');
    if ((inArea || inReview) && hasSelection && key === 'Escape') return runKey('edit.clearSelection');
    /*
     * ESC GOES BACK OUT ONE LEVEL, never further. Before this, one Esc anywhere in the flow left the whole
     * flow - from inside a tool, or from inside rim define mode - which is a long way to travel for a key
     * a drawing program uses to put the brush down. The rungs, innermost first: a live selection clears
     * (above); a tool that is not Select goes BACK TO SELECT, which is where the step opened and where a
     * drawing program rests; and then the step itself is left, one step at a time.
     *
     * THE LAST RUNG USED TO BE `dental.exit`, AND THAT BROKE THE RULE THE LADDER IS NAMED FOR. Exit is
     * not one level out - it leaves the whole flow AND removes the model's supports, hand edits and
     * dental policy (`dental/flow.ts exitCommands`). So the last Esc of a sequence destroyed work, and
     * on the deck - where a live session can now sit under the Items page - it did so with the screen
     * unchanged and only a status line to show for it. Reproduced in the browser on 2026-11-17.
     *
     * `dental.back` is the honest last rung: out of rim define mode keeping the drawing, out of a step
     * to the one before, and out of Step 1 to the case. It asks before discarding hand work, which the
     * command it replaced never did. Leaving the flow for the bench is now a deliberate press on
     * Exit, never a keystroke.
     */
    // The innermost rung of Edit rim: an armed Snap rim is put down before the mode itself is left.
    if (rim(ui) && key === 'Escape' && ui.dentalRimSnap) return runKey('dental.rim.snap');
    if ((inArea || inReview) && key === 'Escape' && ui.tool !== 'select') return runKey('dental.tool.select');
    // In Edit the ladder stops at Select: Esc never means Done or Discard changes (docs/EDIT-WORKFLOW-PLAN.md section 7).
    if (key === 'Escape' && editing(ui)) return undefined;
    if (key === 'Escape') return runKey('dental.back');
    return undefined;
  },
  uiEditsSupports: reviewing,
  uiSelectsTips: area,
});
