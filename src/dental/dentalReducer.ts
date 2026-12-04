/**
 * The reducer of the dental mode: what each dental session event does to the session. Pure - no React, no scene -
 * so it is called only through the `reduce` of `registerEditMode` in editingMode.ts and can be tested on its own.
 */
import type { SessionKit } from '@mixo-geocore/editing/modes';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import { stageAfterOrientation, stageBeforeSupports } from '../denture/state/dentureStages';
import type { DentalEvent } from './dentalSession';

export const isDentalEvent = (event: SessionEvent): event is DentalEvent => DENTAL_EVENTS.has(event.type);
const DENTAL_EVENTS = new Set<string>(['startDental', 'switchDentalProfile', 'dentalLoading', 'dentalOriented', 'openDentalSupports',
  'dentalOrientFailed', 'dentalRimNeeded', 'dentalRimReopen', 'setDentalRimSelected', 'setDentalRimSnap', 'setDentalRimByHand', 'editDentalArea', 'openDentalArea', 'setDentalTool', 'dentalRimDefined', 'dentureOriented', 'dentalBadFile', 'dismissDentalNotice', 'acceptDentalOrientation', 'acceptDentalArea', 'finishDental',
  'addAnotherDental', 'exportedDental', 'backDental', 'setDentalRadius']);

const finished = (state: EditSession, unitId: string): readonly string[] => (state.dentalFinished.includes(unitId) ? state.dentalFinished : [...state.dentalFinished, unitId]);

export function reduceDental(state: EditSession, event: DentalEvent, { withMode, set, emptySelection: NO_SELECTION }: SessionKit): EditSession {
  switch (event.type) {
    case 'startDental':
      return state.mode === 'off'
        // The finished list belongs to the CASE, not to this visit: `resume` keeps it (see the event).
        ? { ...withMode(state, 'dental'), dentalStage: 'aligner', dentalProfile: event.profile, dentalAligner: 'prompt', dentalNotices: [], dentalProposal: undefined, dentalFinished: event.resume ? state.dentalFinished : [], dentalUnitId: undefined, dentalEditing: false }
        : state;
    case 'switchDentalProfile':
      return state.mode === 'dental' && state.dentalStage === 'aligner'
        ? { ...state, dentalProfile: event.id, dentalAligner: 'loading', dentalNotices: [], dentalProposal: undefined }
        : state;
    case 'dentalLoading':
      return state.mode === 'dental' && state.dentalStage === 'aligner'
        ? { ...state, dentalAligner: 'loading', dentalNotices: [], dentalProposal: undefined, dentalUnitId: event.unitId }
        : state;
    case 'openDentalSupports':
      // Step 3 rests on Select, as it does on every other way in: a step opens on the tool that changes nothing.
      return state.mode === 'dental' && state.dentalStage === 'aligner'
        ? { ...state, dentalStage: 'review', dentalUnitId: event.unitId, dentalAligner: 'ready', dentalProposal: undefined,
          dentalNotices: event.notices ?? [], tool: 'select', selectStyle: 'click', addAction: 'add', selection: NO_SELECTION, dentalEditing: true }
        : state;
    case 'dentalOriented':
      return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'loading'
        ? { ...state, dentalAligner: 'ready', dentalProposal: event.proposal, dentalNotices: event.notices }
        : state;
    case 'dentalOrientFailed':
      return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'loading'
        ? { ...state, dentalAligner: 'ready', dentalProposal: undefined, dentalNotices: event.notices }
        : state;
    /*
      * Detection found no rim, so Step 1 does not stop at a notice with no way on: it hands over to rim
      * define mode.
      * aligner while the operator is still drawing it.
      */
    case 'dentalRimNeeded':
      return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'loading'
        ? { ...state, dentalStage: 'rim', dentalAligner: 'ready', dentalProposal: undefined, dentalNotices: event.notices, dentalRimSelected: undefined, dentalRimSnap: false, dentalRimCase: 'none-found' }
        : state;
    case 'setDentalTool':
      /*
       * PICKING A TOOL ONLY EVER PICKS IT, however many times the same one is chosen. It was briefly a
       * toggle - press the pressed tool to clear the switch - and that was wrong twice over. The keys
       * P/E/A/S run this same path, so "press A to make sure Add is in hand" stopped being true and
       * started depending on what was in hand before; the walk caught it at once. And a segment that is
       * pressed to UNpress it is a checkbox wearing a radio button's clothes, and operators double-click.
       *
       * THERE IS NO EMPTY HAND TO RETURN TO. A step rests on Select, which changes nothing until the
       * operator asks it to - the way every drawing program rests on the arrow - so the way out of a tool
       * is to pick up the harmless one, not to empty the hand. Esc goes back to Select.
       */
      return state.mode === 'dental' ? { ...state, tool: event.tool } : state;
    /*
     * REOPENING LETS GO OF THE ANCHOR, and the reason outlived the tools that first gave it. A pick is
     * an INDEX, so one that outlives the drawing it pointed into does not read as nothing: it comes
     * back the moment enough points exist to fill it, and Delete point lights up aimed at a point the
     * operator never chose. Walk `u5e2` caught that on Clear, which now clears the pick itself; the
     * mode opens with nothing picked for the same reason.
     */
    /*
     * Reopening keeps whatever is already drawn: the draft lives on the UNIT, and nothing here
     * touches it. After Cancel that is the loop the operator stepped away from, which is the whole
     * point of coming back; after Done it is empty, because Done turned it into the rim.
     *
     * Nothing is flagged on the session: whether this aligner is hand-drawn is the unit policy, and
     * `next()` reads that.
     */
    /*
     * AND NOTHING IS CHOSEN FOR THE OPERATOR. This event used to carry the tool a closed loop needed,
     * because `appendAnchor` refuses a CLOSED path and opening on Place over one - every seeded rim,
     * and every saved drawing come back to - handed over a tool that could not act, which is the
     * dead-control rule this codebase has paid for twice. One tool did not fix that, it made it
     * unsayable: the target under the press decides, so a closed loop has nothing to append to and
     * needs no tool chosen on its behalf. DO NOT GIVE THIS EVENT A PAYLOAD AGAIN - the caller went on
     * spreading `tool` onto it for a commit after the field went, and nothing complained, because an
     * excess property reaches a union through a spread without tripping the check that would catch it
     * written out in full.
     */
    case 'dentalRimReopen':
      // From Step 1, or - as one of Edit's earlier choices - from the Edit screen (docs/EDIT-WORKFLOW-PLAN.md part 4).
      return state.mode === 'dental' && ((state.dentalStage === 'aligner' && state.dentalAligner === 'ready') || (state.dentalEditing && state.dentalStage === 'review'))
        ? { ...state, dentalStage: 'rim', dentalRimSelected: undefined, dentalRimSnap: false, dentalRimCase: event.rimCase ?? 'edit' }
        : state;
    /*
     * EDIT SUPPORT AREA, one of Edit's earlier choices: an aligner's area tools as a DETOUR. Done rebuilds the
     * supports (only when the area changed) and Cancel puts the detour back; both land on the Edit screen again.
     */
    // From the fresh session `startDental` opens: straight to Step 2, with no proposal - Back re-runs detection.
    case 'openDentalArea':
      return state.mode === 'dental' && state.dentalStage === 'aligner' && !state.dentalEditing
        ? { ...state, dentalStage: 'area', dentalUnitId: event.unitId, dentalAligner: 'ready', dentalProposal: undefined, dentalNotices: [],
          tool: 'select', addAction: 'add', selection: NO_SELECTION }
        : state;
    case 'editDentalArea':
      return state.mode === 'dental' && state.dentalEditing && state.dentalStage === 'review' && stageBeforeSupports(state.dentalProfile) === 'area'
        ? { ...state, dentalStage: 'area', tool: 'select', addAction: 'add', selection: NO_SELECTION, shiftHeld: false, dentalNotices: [] }
        : state;
    case 'setDentalRimByHand':
      // Only between the two cases of a detected area: a rim drawn before, or none found, has no detected rim to go back to.
      return state.mode === 'dental' && state.dentalStage === 'rim' && (state.dentalRimCase === 'detected' || state.dentalRimCase === 'by-hand')
        ? { ...state, dentalRimCase: event.byHand ? 'by-hand' : 'detected', dentalRimSelected: undefined, dentalRimSnap: false } : state;
    case 'setDentalRimSelected':
      return state.mode === 'dental' && state.dentalStage === 'rim' ? { ...state, dentalRimSelected: event.at } : state;
    case 'setDentalRimSnap':
      // Only where there is a drawing to replace: the detected rim is shown, not drawn (`drawingRim`).
      return state.mode === 'dental' && state.dentalStage === 'rim' && (state.dentalRimCase !== 'detected' || !event.armed)
        ? { ...state, dentalRimSnap: event.armed } : state;
    // Done: back to Step 1 with the operator's rim; the unit policy is what records that it is theirs.
    case 'dentalRimDefined':
      if (state.mode === 'dental' && state.dentalStage === 'rim' && state.dentalEditing) {
        // Inside Edit the rim decides the area, so Done goes on to the area detour, never back to Step 1.
        return { ...state, dentalStage: 'area', tool: 'select', addAction: 'add', selection: NO_SELECTION, dentalNotices: [], dentalRimSelected: undefined };
      }
      return state.mode === 'dental' && state.dentalStage === 'rim'
        ? { ...state, dentalStage: 'aligner', dentalAligner: 'ready', dentalNotices: [], dentalRimSelected: undefined }
        : state;
    case 'dentureOriented':
      return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'loading'
        ? { ...state, dentalAligner: 'ready', dentalProposal: undefined, dentalNotices: event.notices ?? [] }
        : state;
    case 'dentalBadFile':
      return state.mode === 'dental' && state.dentalStage === 'aligner'
        ? { ...state, dentalAligner: 'prompt', dentalProposal: undefined, dentalNotices: [{ kind: 'bad-file', message: event.message }] }
        : state;
    case 'dismissDentalNotice':
      return state.mode === 'dental' && state.dentalNotices.some((notice) => notice.kind === event.kind)
        ? { ...state, dentalNotices: state.dentalNotices.filter((notice) => notice.kind !== event.kind) }
        : state;
    case 'acceptDentalOrientation':
      // A denture goes straight to its supports (no support-area step), on Add like Step 3 of an aligner.
      if (state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'ready' && stageAfterOrientation(state.dentalProfile) === 'review') {
        return { ...state, dentalStage: 'review', dentalNotices: [], tool: 'select', selectStyle: 'click', addAction: 'add', selection: NO_SELECTION };
      }
      return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner === 'ready'
        ? { ...state, dentalStage: 'area', tool: 'select', addAction: 'add', selection: NO_SELECTION, dentalNotices: [...(event.noArea ? [{ kind: 'no-area' as const }] : []), ...(event.angleMovedDeg === undefined ? [] : [{ kind: 'angle-moved' as const, deg: event.angleMovedDeg }]), ...(event.angleCheck === undefined ? [] : [{ kind: event.angleCheck === 'none-held' ? 'angle-none-held' as const : 'angle-check-failed' as const }])] }
        : state;
    case 'acceptDentalArea':
      return state.mode === 'dental' && state.dentalStage === 'area'
        // Step 3 rests on Select, whatever Step 2 left on: a step opens on the tool that changes nothing.
        ? { ...state, dentalStage: 'review', dentalNotices: [], tool: 'select', selectStyle: 'click', addAction: 'add', selection: NO_SELECTION }
        : state;
    case 'finishDental':
      return state.mode === 'dental' && state.dentalStage === 'review'
        ? withMode({ ...state, dentalFinished: finished(state, event.unitId) }, 'off')
        : state;
    case 'exportedDental':
      // The stage does NOT move: the operator is still on Step 3 and may Add another or Exit from it.
      return state.mode === 'dental' && state.dentalStage === 'review'
        ? { ...state, dentalFinished: finished(state, event.unitId) }
        : state;
    case 'addAnotherDental':
      return state.mode === 'dental' && state.dentalStage === 'review'
        ? { ...state, dentalStage: 'aligner', dentalAligner: 'prompt', dentalNotices: [], dentalProposal: undefined, dentalUnitId: undefined, dentalFinished: finished(state, event.unitId), selection: NO_SELECTION, shiftHeld: false }
        : state;
    case 'backDental':
      if (state.mode !== 'dental') return state;
      // A detour of Edit (its area, its rim) is left for the Edit screen it came from, never for a step before it.
      if (state.dentalEditing && (state.dentalStage === 'area' || state.dentalStage === 'rim')) {
        return { ...state, dentalStage: 'review', tool: 'select', selectStyle: 'click', addAction: 'add', selection: NO_SELECTION, shiftHeld: false, dentalRimSelected: undefined, dentalNotices: [] };
      }
      switch (state.dentalStage) {
        case 'review': return stageBeforeSupports(state.dentalProfile) === 'aligner'
          ? { ...state, dentalStage: 'aligner', dentalAligner: 'ready', dentalNotices: [], selection: NO_SELECTION, shiftHeld: false }
          : { ...state, dentalStage: 'area', tool: 'select', selection: NO_SELECTION, shiftHeld: false };
        case 'area': return { ...state, dentalStage: 'aligner', dentalAligner: 'ready', dentalNotices: [] };
        /*
         * Cancel out of Edit rim returns to Step 1 - the honest parent of this detour - with the aligner still on the
         * plate. Since 2026-11-28 the DRAWING IS DISCARDED on the way (App.tsx `dental.back` clears it): the rim in
         * force is untouched, and Edit rim opens on that again (docs/EDIT-WORKFLOW-PLAN.md section 7).
         */
        case 'rim': return { ...state, dentalStage: 'aligner', dentalAligner: 'ready', dentalRimSelected: undefined };
        /*
         * BACK AT STEP 1 PUTS STEP 1 BACK TO WAITING, and leaves the rest of the session alone. The
         * command handler in `App.tsx` shows the Items page alongside this; what it no longer does is
         * send `exit`, which used to discard `dentalFinished` and with it every item the operator had
         * already finished in this case.
         *
         * The stage does NOT change - Step 1 is where the flow waits for an aligner, and that is
         * exactly the state being returned to. `dentalProfile` survives on purpose: the next row the
         * operator opens is the same kind of job, and `startItem` reads it.
         */
        case 'aligner': return { ...state, dentalAligner: 'prompt', dentalProposal: undefined, dentalNotices: [], dentalUnitId: undefined };
      }
      return state;
    case 'setDentalRadius': return set(state, 'dentalRadius', event.radius);
  }
}
