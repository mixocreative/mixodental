import { entryReason, generatingReason, heavyReason, registerCommands, registerStepHints, type Command, type UiState } from '@mixo-geocore/editing/commands';
import { editGesture, type EditGesture, type Gesture } from '@mixo-geocore/editing/gesture';
import { runKey } from '@mixo-geocore/editing/keys';
import { rimDeleteReason, rimDoneReason } from './rim/rimStepText';
import { registerEditMode, type SessionKit } from '@mixo-geocore/editing/modes';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import type { EditTool, StatusMessage } from '@mixo-geocore/editing/types';
import type { DentalProposal } from '@mixo-geocore/host/dental/dental';
import { stageAfterOrientation, stageBeforeSupports } from '../denture/state/dentureStages';
import '../denture/state/dentureCommands';
import { kindText } from '../denture/kindText';
import { onBench } from '../bench/benchScene';
import { flowEndsAtExport } from '../scenes/sceneMap';

/*
 * The dental flow as an app mode of the shared editor (mixo-geocore editing/modes.ts): its session
 * fields and events, its own tools (Step 2's Paint and Erase), gestures, keys, status lines, locks
 * and command rows. Importing this module registers it; the app entry and the test setup import it
 * before the first session is made. The generic Support Edit Mode and zones come from the package.
 */

/**
 * The dental flow's steps: 1 aligner (drop, check, orient), 2 support area, 3 supports, plus `rim` -
 * a detour out of Step 1 when detection finds no rim and the operator draws it by hand.
 *
 * THERE IS NO LONGER A TYPE STEP. The appliance kind is chosen per run on the Drop page, because
 * detection takes the profile as an ARGUMENT - there is nothing to detect against until the purpose
 * is known, so asking inside the flow was always one screen too late (design doc §10, E1).
 */
export type DentalStage = 'aligner' | 'rim' | 'area' | 'review';
/**
 * Rim define mode's two tools. Deliberately NOT called Paint or Select: those words belong to marking a
 * surface and to picking objects, and reusing either for placing boundary points would tell a reader the
 * wrong thing about what the drag does.
 */
/** Step 1 itself: waiting for a file, reading and orienting it, or showing the oriented aligner. */
export type DentalAligner = 'prompt' | 'loading' | 'ready';
/** A message the dental bar shows in a step; `bad-file` carries the import error line. */
export type DentalNotice =
  | { kind: 'bad-file'; message: StatusMessage }
  | { kind: 'failed' } | { kind: 'denture-failed' } | { kind: 'uncertain' } | { kind: 'holes' } | { kind: 'mismatch' } | { kind: 'no-area' }
  /** Step 2: the print-angle confirm moved the automatic pick to this tilt (degrees, shown to 0.1). */
  | { kind: 'angle-moved'; deg: number }
  /*
   * THE TWO WAYS THE PRINT-ANGLE CONFIRM CAN FAIL, which until now said nothing (audit MIXO-02).
   *
   * `confirmPick` returns `confirmed: undefined` when NO tilt in the tried set produces a build that
   * holds, and the promise can reject outright. Both used to reach the same `accept()` as "the first
   * pick was confirmed" - three outcomes, one screen - so an operator could paint an area and build
   * supports on an angle the app had privately judged unusable, and hear about it later from the
   * Step 3 check or an export refusal, after the work.
   *
   * They are two notices and not one because the operator's next move differs: nothing held is an
   * answer about THIS MODEL, and the check not finishing is an answer about the RUN.
   */
  | { kind: 'angle-none-held' } | { kind: 'angle-check-failed' };

type Proposal = Extract<DentalProposal, { kind: 'proposal' }>;

export type DentalEvent =
  /**
   * The full-screen start (components/StartScreen): straight to Step 1 with this type; `file` is read
   * by the app once Step 1 waits for it.
   *
   * `resume` says this is ANOTHER ITEM OF THE SAME CASE rather than a new one, and it exists because
   * mode `off` does not mean "nothing finished". `finishDental` leaves the mode off and KEEPS
   * `dentalFinished`, so opening the next row from the deck came through here and cleared the list -
   * the finished rows lost their mark, "items left" went back up, and `exitCommands` no longer spared
   * them, so Exit on a reopened one removed the supports it had already exported.
   */
  | { type: 'startDental'; profile: string; file?: File; resume?: true }
  | { type: 'switchDentalProfile'; id: string }
  /** `unitId`: the aligner is read and on the plate (Step 1 is now working on it). */
  | { type: 'dentalLoading'; unitId?: string }
  | { type: 'dentalOriented'; proposal: Proposal; notices: readonly DentalNotice[] }
  | { type: 'dentalOrientFailed'; notices: readonly DentalNotice[] }
  /**
   * Orientation could not find a rim, so Step 1 hands straight over to rim define mode rather than leaving
   * a notice with no way on. The notices still travel, because the mode says in words why it opened.
   */
  | { type: 'dentalRimNeeded'; notices: readonly DentalNotice[] }
  /**
   * THE WAY BACK IN. Step 1 reopens rim define mode for an aligner whose rim is the operator to draw.
   *
   * A SEPARATE EVENT from `dentalRimNeeded`, which means "detection ran and found no rim" and is
   * accepted only while the aligner is still loading. Widening that guard would have made one event
   * mean both "the detector gave up" and "the operator asked to come back", and the notices it
   * carries belong only to the first. Both are live, and they say different things.
   */
  /** Edit rim opened from Step 1, saying what it opens on (session `dentalRimCase`); absent = a rim to edit. */
  | { type: 'dentalRimReopen'; rimCase?: 'detected' | 'edit' | 'none-found' }
  /**
   * Picks out one anchor of the drawing, or lets go of it (`undefined`). Set by Adjust picking an anchor
   * up, so the gesture that moves a point is the same one that chooses it - there is no separate select
   * tool in a mode whose whole job is one loop.
   */
  | { type: 'setDentalRimSelected'; at: number | undefined }
  /** Snap rim armed or put down: while armed, the next click on the model takes the edge loop nearest it. */
  | { type: 'setDentalRimSnap'; armed: boolean }
  /** Edit rim on a detected aligner: the operator chose to draw by hand (true), or went back to the detected rim (false). */
  | { type: 'setDentalRimByHand'; byHand: boolean }
  /** Edit's "Edit support area": from the Edit screen into the area tools, as a detour that returns to Edit. */
  | { type: 'editDentalArea' }
  /** Prepare resumed at Step 2: a file left there with Step 2 work (`flow.ts` `opensAtArea`), its angle untouched. */
  | { type: 'openDentalArea'; unitId: string }
  /**
   * Picks a tool in a dental step AND arms it. A step opens with no tool in hand, the way a drawing program
   * does: until the operator chooses one, a drag on the model does nothing and the view turns instead.
   */
  | { type: 'setDentalTool'; tool: EditTool }
  /**
   * Done in rim define mode: the drawn rim is the aligner's, and Step 1 takes it from there. What marks
   * the aligner as hand-drawn from then on is the unit's own manual-area policy, not any session flag:
   * `next()` asks `isManualArea(unit.dental)`, which survives Cancel, a reopen and a reload.
   */
  | { type: 'dentalRimDefined' }
  /**
   * OPEN A MODEL THAT ALREADY HAS ITS SUPPORTS STRAIGHT AT STEP 3.
   *
   * WHY IT IS NOT THE ORDINARY DOOR. Every other way in starts at Step 1, which is the ORIENT step -
   * and since 2026-11-18 entering a re-orient deletes the supports already built. So for a card the
   * deck's Auto-gen has finished, or one reopened from a saved project with its supports in it, the
   * ordinary door destroys exactly the work the operator pressed Open to look at. Owner's ruling 2:
   * an auto-generated card opens at Step 3, never Step 1.
   *
   * WHY NO PROPOSAL IS NEEDED. Step 1's proposal is Step 1's evidence; Step 3 reads the UNIT - its
   * policy, its placement, its supports. The two places that still look at the session's proposal
   * both fall back to the unit's own rim (`App.tsx`), which is where the answer lives for a model
   * that has been through the flow once already.
   *
   * THE CALLER OWNS THE PRECONDITION, because a session reducer cannot see the scene: send this only
   * for a unit that carries an accepted dental policy AND supports. Sent for anything else it would
   * open an empty Step 3, which is a screen with nothing to edit.
   *
   * ANY ACCEPTED POLICY, not two-contour alone. A painted or hand-drawn area is a `legacy` policy
   * that reaches Step 3 with real supports on the plate, and the narrow test sent those cards
   * through Step 1's door instead - which re-orients and deletes the supports they came for.
   */
  | {
    type: 'openDentalSupports'; unitId: string;
    /**
     * What the run that built these supports has to report - the print-angle check's three outcomes,
     * the same notices `acceptDentalOrientation` carries on the walked path. Without them an
     * auto-gen whose angle check held NOTHING would open a clean-looking Step 3, which is the one
     * place the app knows its central claim failed for this model going quiet.
     */
    notices?: readonly DentalNotice[];
  }
  /** A denture is upright and its print angles are scanned (it has no aligner proposal). */
  | { type: 'dentureOriented'; notices?: readonly DentalNotice[] }
  | { type: 'dentalBadFile'; message: StatusMessage }
  | { type: 'dismissDentalNotice'; kind: DentalNotice['kind'] }
  /** `angleCheck` is absent when the angle was PROVED; the two values are the outcomes that were silent (MIXO-02). */
  | { type: 'acceptDentalOrientation'; noArea?: boolean; angleMovedDeg?: number; angleCheck?: 'none-held' | 'failed' }
  | { type: 'acceptDentalArea' }
  /** OK in Step 3: this aligner is finished and the flow ends; it stays on the plate. */
  | { type: 'finishDental'; unitId: string }
  /**
   * THE STEP EXPORTED ITS ALIGNER, so that aligner is finished even though the flow stays open.
   *
   * Without this, Export STL wrote a correct file and then Exit THREW THE WORK AWAY: `exitCommands`
   * removes the supports and the dental policy of any unit not in `dentalFinished`, and OK was the
   * only thing that ever put one there. With OK gone under FLOW_END, the one remaining way out of
   * Step 3 destroyed what had just been exported. The STL survived; the plate did not.
   *
   * It touches the SESSION ONLY - no scene command - on purpose. Finishing also arranges the plate,
   * and arranging moves the unit, which drops the build the export is reading and makes `runExport`
   * refuse it as stale. So the bookkeeping that keeps the work safe happens here, and arranging
   * stays with Add another aligner, which is where the next object makes room necessary.
   */
  | { type: 'exportedDental'; unitId: string }
  /** Add another aligner in Step 3: this one is finished, Step 1 opens again with the same type. */
  | { type: 'addAnotherDental'; unitId: string }
  | { type: 'backDental' }
  | { type: 'setDentalRadius'; radius: number };

/**
 * What a press does in the dental flow. Step 2: `brush` is the area brush while Paint or Erase is on
 * (`kind` is the stamp's `allow`); with Add or Select it is undefined and `edit` is the tool, working
 * on the suggested tips. Step 3: the Support Edit Mode tools (`edit`) work inside the step.
 */
export type DentalGesture =
  | { kind: 'dental-aligner'; phase: DentalAligner; proposal: Proposal | undefined; notices: readonly DentalNotice[]; profile: string | undefined }
  | { kind: 'dental-area'; brush: { radius: number; kind: 'allow' | 'erase' } | undefined; edit: EditGesture | undefined; notices: readonly DentalNotice[] }
  /** Rim define mode. The drawn path itself is scene state, so it reaches the panel as a prop, not through here. */
  | { kind: 'dental-rim'; selected: number | undefined; notices: readonly DentalNotice[]; rimCase: EditSession['dentalRimCase']; snap: boolean }
  /** Step 3 always has a tool in hand: it rests on Select, which changes nothing until asked. */
  | { kind: 'dental-review'; edit: EditGesture | undefined; editing: boolean };

declare module '@mixo-geocore/editing/types' {
  interface ExtraEditModes { dental: true }
  /** `paint` and `erase` are dental Step 2's support-area brushes (Step 2 offers all four). */
  interface ExtraEditTools { paint: true; erase: true }
  interface ExtraStepKinds { dentalArea: true }
}

declare module '@mixo-geocore/editing/session' {
  interface EditSession {
    dentalStage: DentalStage;
    /** The chosen aligner profile id; the last choice outlasts the mode (Step 0 highlights it). */
    dentalProfile: string | undefined;
    dentalAligner: DentalAligner;
    dentalNotices: readonly DentalNotice[];
    dentalProposal: Proposal | undefined;
    dentalRadius: number;
    /** Aligners finished in this visit of the flow (OK, or Add another aligner): Exit keeps them as they are. */
    dentalFinished: readonly string[];
    /** The aligner Steps 1 to 3 work on, once it is read (Exit clears only this one). */
    dentalUnitId: string | undefined;
    /** Rim define mode's current tool. */
    /**
     * Rim define mode: which anchor is picked out, as an index into the drawn path, or none.
     *
     * SESSION STATE, NOT SCENE STATE. The drawing itself is scene state so app history undoes an
     * anchor like anything else; a selection is not an edit and must not land on that history, or every
     * Undo would step back through anchors the operator merely looked at.
     */
    dentalRimSelected: number | undefined;
    /**
     * Snap rim is ARMED: the next click on the model takes the whole edge loop nearest it (docs/EDIT-WORKFLOW-PLAN.md
     * 7a, round 12 - Fable and Codex both chose arm-then-click). Session state for the reason `dentalRimSelected` is:
     * arming is not an edit, so it must not land on the undo history. Every way into Edit rim puts it down.
     */
    dentalRimSnap: boolean;
    /**
     * EDIT, NOT PREPARE (docs/EDIT-WORKFLOW-PLAN.md section 7): this visit opened a file that already had its supports,
     * through `openDentalSupports` - the one door a built file comes through. It is one screen with no step number, no
     * Back and no Next; it ends with Done (keep) or Discard changes. `startDental` clears it, so the guided sequence
     * (Prepare) never inherits it.
     */
    dentalEditing: boolean;
    /**
     * WHAT EDIT RIM IS WORKING ON (docs/EDIT-WORKFLOW-PLAN.md section 7, R5), set by the way the mode opened:
     * 'detected' - an aligner whose support area was detected, shown as its outline only; 'by-hand' - the same after
     * the explicit "Draw the rim by hand", which replaces the detected area; 'edit' - a rim the operator drew before,
     * or a denture's; 'none-found' - detection found no rim. Set again every time the mode opens, so the by-hand
     * choice is never carried into a later visit.
     */
    dentalRimCase: 'detected' | 'by-hand' | 'edit' | 'none-found';
  }
  interface ExtraSessionEvents { dental: DentalEvent }
}

declare module '@mixo-geocore/editing/gesture' {
  interface ExtraGestures { dental: DentalGesture }
}

declare module '@mixo-geocore/editing/commands' {
  interface ExtraCommandIds {
    'supports.dentalAuto': true;
    'dental.useDetected': true; 'dental.next': true; 'dental.generate': true; 'dental.back': true; 'dental.finish': true; 'dental.addAnother': true; 'dental.export': true;
    'dental.tool.paint': true; 'dental.tool.erase': true; 'dental.tool.add': true; 'dental.tool.select': true;
    'dental.denture.flipFront': true; 'dental.denture.flipTeeth': true;
    'dental.rim.enter': true; 'dental.rim.snap': true; 'dental.rim.close': true; 'dental.rim.clear': true; 'dental.rim.deletePoint': true; 'dental.rim.done': true;
    'dental.editDone': true; 'dental.editDiscard': true; 'dental.rim.drawByHand': true; 'dental.rim.detect': true; 'dental.edit.area': true; 'dental.edit.angle': true;
  }
  interface UiState {
    /** The reviewed dental contact placement matches the current model and paint. */
    dentalPreviewReady?: boolean;
    /** Dental Step 1: an aligner is read and oriented (or orientation failed), so Next may go on. */
    dentalAlignerReady?: boolean;
    /** The active model is an "Any model" card (no type, `src/anyModel/README.md`). */
    anyModel?: boolean;
    /** Step 1: the print-angle search or its confirm is still running (Next waits for it). */
    dentalTiltBusy?: boolean;
    /** Dental Step 1: the detector proposed an orientation (Auto orientation can re-apply it). */
    dentalProposed?: boolean;
    /** A denture's case flip (`PrintUnit.dentureFlip`): the sides turned round on this scan. */
    dentalFlip?: { front: boolean; teeth: boolean };
    /** The case's type orients without a front or teeth side (its Orient graph has no upDecision), so Flip does nothing. */
    dentalNoSides?: boolean;
    /** The dental step: Back is offered from Step 1 on. */
    dentalStage?: DentalStage;
    /** Edit, not Prepare: a built file opened from the deck (session `dentalEditing`). No Back, no Next; Done or Discard changes. */
    dentalEditing?: boolean;
    /**
     * Edit rim: what the mode is working on. `detected` - an aligner whose area was detected, shown as its outline
     * only; `by-hand` - the same aligner after Draw the rim by hand; `edit` - a rim the operator drew before, or a
     * denture's rim; `none-found` - detection found no rim, so the operator draws one.
     */
    dentalRimCase?: 'detected' | 'by-hand' | 'edit' | 'none-found';
    /** Dental Step 3: the supports are built for the current model and settings, so the aligner can be finished. */
    dentalReviewReady?: boolean;
    /** Dental Step 3: the last build of the current model and settings failed or was cancelled; no build is coming until a change. */
    dentalBuildFailed?: boolean;
    /** Rim define mode: the tool in hand. */
    /** Rim define mode: the anchor picked out, so Delete point has a subject (and a reason when it has none). */
    dentalRimSelected?: number;
    /** Edit rim: Snap rim is armed (session `dentalRimSnap`). */
    dentalRimSnap?: boolean;
    /** Rim define mode: how many anchors the operator has placed. */
    dentalRimAnchors?: number;
    /** Rim define mode: the drawn path is a closed loop. */
    dentalRimClosed?: boolean;
    /** Rim define mode: the drawing on the unit is the operator's own work, not a seeded trace (`rimDraftSeeded`). */
    dentalRimDrawn?: boolean;
    /**
     * Rim define mode: why the drawn loop cannot be used yet (a `SurfacePathProblem` code), or absent when
     * it can. Keeping the CODE, not a sentence, keeps the reason translatable where it is shown.
     */
    dentalRimProblem?: string;
  }
}

const isDentalEvent = (event: SessionEvent): event is DentalEvent => DENTAL_EVENTS.has(event.type);
const DENTAL_EVENTS = new Set<string>(['startDental', 'switchDentalProfile', 'dentalLoading', 'dentalOriented', 'openDentalSupports',
  'dentalOrientFailed', 'dentalRimNeeded', 'dentalRimReopen', 'setDentalRimSelected', 'setDentalRimSnap', 'setDentalRimByHand', 'editDentalArea', 'openDentalArea', 'setDentalTool', 'dentalRimDefined', 'dentureOriented', 'dentalBadFile', 'dismissDentalNotice', 'acceptDentalOrientation', 'acceptDentalArea', 'finishDental',
  'addAnotherDental', 'exportedDental', 'backDental', 'setDentalRadius']);

const finished = (state: EditSession, unitId: string): readonly string[] => (state.dentalFinished.includes(unitId) ? state.dentalFinished : [...state.dentalFinished, unitId]);

function reduceDental(state: EditSession, event: DentalEvent, { withMode, set, emptySelection: NO_SELECTION }: SessionKit): EditSession {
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

/** Step 1 takes a dropped or chosen file only while it waits for one (not while reading the last). */
export function acceptsDentalDrop(state: EditSession): boolean {
  return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner !== 'loading';
}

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
    case 'rim': return { kind: 'dental-rim', selected: session.dentalRimSelected, notices: session.dentalNotices, rimCase: session.dentalRimCase, snap: session.dentalRimSnap };
    case 'area': return areaGesture(session);
    case 'review': return { kind: 'dental-review', edit: editGesture(session), editing: session.dentalEditing };
  }
}

/** Supports can be picked, added and deleted in dental Step 3, which reuses the Support Edit Mode tools. */
const reviewing = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'review';
/** Dental Step 2: the area and its suggested tips (its four tools). */
const area = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'area';
/** Rim define mode: Step 1's detour where the operator draws the rim detection could not find. */
const rim = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'rim';
/**
 * Edit rim with something to draw on: every case but a DETECTED aligner area before Draw the rim by hand, where the
 * mode shows the detected outline only - there is nothing of the operator's to close, clear or finish yet.
 */
const drawingRim = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalRimCase'>) => rim(s) && s.dentalRimCase !== 'detected';
/**
 * RIM AS STEP 1 (round 39): an aligner's rim in the forward flow is a STEP, not a mode - the title reads "Rim · 1 / 4"
 * (DentalBar) - so it is left like Step 1 was: the Back arrow goes to the files, and ONE forward key, Next, goes on to
 * the print angle with the rim on screen. Edit's rim detour and a denture's rim stay a mode (Cancel / Done).
 * Why not Cancel here: Back on the print angle now OPENS this step, so a Cancel that returned to the print angle made
 * the two keys a loop with no way to the files (Fable D, Codex B; docs/design.md round 39).
 */
export const isRimStep = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing' | 'dentalKind'>) =>
  rim(s) && !s.dentalEditing && s.dentalKind !== 'denture';
/** Rim as Step 1 with nothing of the operator's drawn, on a rim in force: Next keeps that rim and does not build. */
export const rimStepKeeps = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing' | 'dentalKind' | 'dentalRimDrawn' | 'dentalRimCase'>) =>
  isRimStep(s) && !s.dentalRimDrawn && s.dentalRimCase !== 'none-found';
/** A detour of Edit: its support area (Edit support area, or after Edit rim's Done). Left by Cancel or Done, back to Edit. */
const detour = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing'>) => area(s) && s.dentalEditing === true;
/** Edit's own screen: a built file opened from the deck, on its supports. No step navigation lives here. */
const editing = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing'>) => reviewing(s) && s.dentalEditing === true;

/**
 * Why a denture's Flip buttons are greyed on Step 1, or undefined when they work (also undefined off Step 1, where
 * they are hidden). A type without a front or teeth side says so: the flip acts inside the Orient graph's upDecision,
 * and a button that silently did nothing is the failure this guards against (plan E1).
 */
const flipBlocked = (s: UiState): { key: string } | undefined => {
  if (s.mode !== 'dental' || s.dentalStage !== 'aligner' || s.dentalKind !== 'denture') return undefined;
  if (s.dentalNoSides) return { key: 'This type stands on a flat base: it has no front or teeth side to turn round.' };
  return s.dentalAlignerReady && s.dentalProposed && !s.dentalTiltBusy ? undefined : { key: 'Wait until the print angles are checked.' };
};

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
    // Edit rim says what it is working on: the detected outline, a drawing being made, or a rim to adjust.
    'dental-rim': (press) => (press.kind === 'dental-rim' && press.snap
      ? 'Click an edge of the model to take its whole loop. Esc stops.'
      : press.kind === 'dental-rim' && press.rimCase === 'detected'
      ? 'This rim was detected: its edge is drawn on the model. Press Draw the rim by hand to replace it, or Cancel.'
      : press.kind === 'dental-rim' && press.rimCase === 'edit'
      ? 'Drag a point to move the rim; click the line to add one. Press Done when the rim fits.'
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

const always = () => true;
const never = () => undefined;

/** One of Step 2's four tools: Paint, Erase, Add, Select (keys P, E, A, S). */
/*
 * One of the four tool keys in Step 2. `alsoInStep3` belongs to Select alone. The switch stays Step 2
 * only (Step 3 draws its own, carrying Add and Select), but Esc in Step 3 runs this command to go back
 * to Select, and `keyAction` drops any command that is not ENABLED. So Select is enabled in both steps
 * and shown in one: a key with no button of its own here, because the switch in Step 3 already has it.
 */
function areaTool(tool: EditTool, label: string, hint: string, shortcut: string, alsoInStep3 = false): Command {
  const where = (s: Pick<UiState, 'mode' | 'dentalStage'>) => area(s) || (alsoInStep3 && reviewing(s));
  return {
    role: 'secondary', shortcut, label: () => label, hint: () => hint,
    visible: area, enabled: (s) => where(s) && s.heavy === undefined,
    disabledReason: (s) => (where(s) && s.heavy === undefined ? undefined : s.heavy !== undefined ? heavyReason(s) : undefined),
    pressed: (s) => s.tool === tool,
  };
}

/** Why OK and Add another are off in Step 3: a build running, a failed build (nothing is coming until a change), or one not landed yet. */
const reviewReason = (s: UiState) => (s.generating ? generatingReason : s.dentalReviewReady ? undefined
  : s.dentalBuildFailed ? { key: 'The supports could not be built. Change a setting to build them again, or press Back.' }
    : { key: 'Wait until the supports are built.' });

/**
 * THE WAY ON FROM STEP 3, decided once. OK while there is a bench to hand the operator back to, and
 * the export of this step when there is not (src/scenes/sceneMap.ts). Both review footers ask this
 * rather than naming a command, so the scene flag moves them together and neither is left behind.
 *
 * (No apostrophes above on purpose: i18n.test.ts scrapes single-quoted runs out of this file, and a
 * pair of them in a comment reads as a UI string that wants translating into three languages.)
 */
export const reviewWayOn = (): 'dental.finish' | 'dental.export' => (flowEndsAtExport() ? 'dental.export' : 'dental.finish');

/*
 * INDEX OF THE BUTTONS BELOW, by the screen they are on (added 2026-11-30 for a designer finding their way,
 * docs/STEPS.md recipe 3). Each entry is one button: label, hint, shortcut, when it shows, when it is greyed out
 * and the words for why. What a button DOES when pressed is not here - docs/STEPS.md has the table of where.
 *
 *   Step 1, Print angle       dental.useDetected, dental.next
 *   Step 2, Support area      dental.generate (its Next, and Done in Edit), the four tools dental.tool.paint /
 *                             erase / add / select (made by areaTool, at the end)
 *   Step 3, Supports          dental.finish (OK), dental.export (Export STL), dental.addAnother
 *   Every step                dental.back (Back, or Cancel inside a mode or a detour)
 *   Edit (a built file)       dental.editDone, dental.editDiscard, and its earlier choices dental.edit.area,
 *                             dental.rim.enter (Edit rim), dental.edit.angle (Change print angle)
 *   Edit rim                  dental.rim.snap, close, clear, deletePoint, done, drawByHand, detect
 *   A denture, Step 1         dental.denture.flipFront, dental.denture.flipTeeth
 *   The deck                  supports.dentalAuto
 *
 * THE GENERAL EDITOR BUTTONS - Check, Add, Remove, Delete selection, Export of the whole plate and the rest - are
 * NOT in this file. They come from the engine, in vendor/mixo-geocore/editing/commands.ts, which is copied in by
 * scripts/vendor-geometry.mjs and must never be edited by hand: their words are changed in the mixo-geocore repo.
 *
 * (No apostrophes in this comment either: i18n.test.ts reads single-quoted runs in this file as UI words.)
 */
registerCommands({
  'supports.dentalAuto': {
    role: 'secondary', label: () => 'Aligner Support Production', hint: () => 'Detect an aligner lower opening, review orientation, then limit supports to its approved lower area',
    // OFF ON AN ANY MODEL UNIT (round 32, Fable D over Codex E): run here it left dental work under the Any model marker,
    // which its card could not reopen. The card's type question is the one way into dental work, with its Undo.
    visible: always, enabled: (s) => onBench(s) && !s.generating && !s.anyModel,
    disabledReason: (s) => (s.generating ? generatingReason : s.mode !== 'off' ? entryReason(s)
      : s.anyModel ? { key: 'This model is set to Any model. Choose a type on its card to make aligner supports.' } : undefined),
  },
  'dental.useDetected': {
    // NOT primary (Fable + Codex review, 2026-11-27): Next is Step 1's one primary; a second red key in the same dock
    // made the way back to the proposal look like the way on.
    role: 'secondary', label: () => 'Auto orientation', hint: (s) => kindText('Rotate the aligner to the proposed orientation again', s.dentalKind),
    visible: (s) => s.mode === 'dental' && s.dentalStage === 'aligner', enabled: (s) => Boolean(s.dentalProposed),
    disabledReason: (s) => (s.dentalProposed ? undefined : { key: kindText('No orientation was proposed for this aligner.', s.dentalKind) }),
  },
  'dental.next': {
    role: 'primary', label: () => 'Next', hint: (s) => kindText('Keep the current orientation and review the proposed support area', s.dentalKind),
    visible: (s) => s.mode === 'dental', enabled: (s) => Boolean(s.dentalAlignerReady) && !s.dentalTiltBusy,
    disabledReason: (s) => (!s.dentalAlignerReady ? { key: kindText('Add an aligner first.', s.dentalKind) } : s.dentalTiltBusy ? { key: 'Wait until the print angles are checked.' } : undefined),
  },
  'dental.generate': {
    // In Edit's support-area detour this is the detour's Done: it rebuilds only when the area changed (App.tsx).
    role: 'primary', label: (s) => (s.dentalEditing ? 'Done' : 'Next'),
    hint: (s) => (s.dentalEditing ? 'Build the supports on this area and go back to Edit. Your hand edits may be replaced'
      : 'Build supports from the reviewed dental tips and continue to final review'),
    visible: (s) => s.mode === 'dental', enabled: (s) => !s.generating && Boolean(s.dentalPreviewReady),
    disabledReason: (s) => (s.generating ? generatingReason : s.dentalPreviewReady ? undefined : { key: 'Wait for safe dental tips before continuing.' }),
  },
  /*
   * One control, two honest readings, because the flow holds two kinds of place. In a STEP it is step
   * navigation: the arrow beside Next, back to the step before. In a MODE - rim define mode is the flow's
   * one such detour - it is the way OUT OF THE MODE, the counterpart of that mode's Done, so it is worded
   * Cancel, carries Esc, and says what leaving costs. The same key never means both at once: a mode is
   * never on screen at the same time as the step dock that owns the arrow.
   */
  'dental.back': {
    role: 'secondary',
    shortcut: (s) => ((rim(s) && !isRimStep(s)) || detour(s) ? 'Esc' : undefined),
    // A detour of Edit is left with Cancel, like Edit rim: it is a mode with a way out, not a step with a step before it.
    label: (s) => ((rim(s) && !isRimStep(s)) || detour(s) ? 'Cancel' : 'Back'),
    hint: (s) => (detour(s) ? 'Put the support area back as it was and return to Edit'
      : isRimStep(s) ? 'Go back to your files'
      : rim(s) ? 'Leave Edit rim. Your drawing is discarded; the rim in force stays as it was'
      : 'Return to the previous step and keep your edits'),
    // Shown in every dental step of PREPARE. Edit has no steps to go back through: it ends with Done or Discard
    // changes (docs/EDIT-WORKFLOW-PLAN.md section 7), so the arrow is not drawn there at all.
    visible: (s) => s.mode === 'dental' && !editing(s), enabled: always, disabledReason: never,
  },
  /*
   * THE TWO WAYS OUT OF EDIT, and each says what it did to the work (owner, 2026-11-28: "user may accidently just exit
   * without know if edits were saved or discarded"). Done keeps the changes in this session - the step card's x does
   * the same - and its status line says Save project is what puts them on disk. Discard changes puts the file back
   * exactly as it was when Edit opened, after a question when there is something to lose.
   */
  'dental.editDone': {
    role: 'primary', label: () => 'Done', hint: () => 'Keep your changes and go back to your files',
    visible: editing, enabled: (s) => !s.generating,
    disabledReason: (s) => (s.generating ? generatingReason : undefined),
  },
  /*
   * EDIT'S EARLIER CHOICES (docs/EDIT-WORKFLOW-PLAN.md section 7, part 4): a short visible list under the tools and
   * settings, each saying what it costs before it runs. Edit rim is `dental.rim.enter`, shown here too.
   */
  'dental.edit.area': {
    role: 'secondary', label: () => 'Edit support area',
    hint: () => 'Change where supports may grow. Done builds the supports again; your hand edits may be replaced',
    visible: (s) => editing(s) && s.dentalKind !== 'denture', enabled: (s) => editing(s) && !s.generating,
    disabledReason: (s) => (s.generating ? generatingReason : undefined),
  },
  'dental.edit.angle': {
    role: 'destructive', label: () => 'Change print angle',
    hint: () => 'Remove the supports and start again from the print angle',
    visible: editing, enabled: (s) => editing(s) && !s.generating,
    disabledReason: (s) => (s.generating ? generatingReason : undefined),
  },
  'dental.editDiscard': {
    role: 'secondary', label: () => 'Discard changes', hint: () => 'Put this file back the way it was when you opened it, and go back to your files',
    visible: editing, enabled: always, disabledReason: never,
  },
  /*
   * OK HANDS THE OPERATOR THE BENCH to finish in, which is what the flow no longer does: `FLOW_END`
   * in src/scenes/sceneMap.ts routes the end of Step 3 to its own export instead. OK comes back the
   * moment that route does. One flag decides which of the two Step 3 offers.
   */
  'dental.finish': {
    role: 'primary', label: () => 'OK', hint: (s) => kindText('Finish this aligner. It stays on the plate with its supports', s.dentalKind),
    visible: (s) => !flowEndsAtExport() && reviewing(s) && !editing(s),
    enabled: (s) => Boolean(s.dentalReviewReady) && !s.generating,
    disabledReason: reviewReason,
  },
  /*
   * THE END OF THE FLOW. The export used to live only in the bench right panel, so a flow that stops
   * handing the bench back has to carry the export itself or a finished aligner has no way out.
   *
   * It writes the file and STAYS ON STEP 3. It does not also navigate: `runExport` reports a refusal
   * (the model changed, the supports did not build, the safety check could not judge) through the
   * status line and returns the same way it does on success, so a press that navigated would walk
   * the operator away from a file that was never written. Add another aligner and Exit remain the
   * two ways on, and both of them are already honest about where they go.
   */
  'dental.export': {
    role: 'primary', label: () => 'Export STL',
    hint: (s) => kindText('Write this aligner and its supports to one STL file. The aligner stays on this step', s.dentalKind),
    visible: (s) => flowEndsAtExport() && reviewing(s) && !editing(s),
    enabled: (s) => Boolean(s.dentalReviewReady) && !s.generating && !s.exporting,
    disabledReason: reviewReason,
  },
  'dental.addAnother': {
    role: 'secondary', label: (s) => kindText('Add another aligner', s.dentalKind),
    hint: (s) => kindText('Finish this aligner and add the next one of the same type', s.dentalKind),
    visible: (s) => reviewing(s) && !editing(s), enabled: (s) => Boolean(s.dentalReviewReady) && !s.generating,
    disabledReason: reviewReason,
  },
  /*
   * THE WAY BACK INTO THE MODE, from Step 1. Without it the mode was a one-way door: Cancel left the
   * operator in a Step 1 with no rim and no way to get another, and a rim whose side the engine could
   * not settle could never be redrawn. Three separate faults, one missing control.
   *
   * OFFERED EXACTLY WHERE THE DEAD END IS: an aligner that is read and has no detected orientation.
   * That one condition covers all three ways an operator arrives there - detection found no rim and
   * they cancelled out of the drawing, they drew a rim and want it back, detection could not look at
   * all, or - since 2026-11-09 - detection DID find a rim and the operator wants to correct it.
   * Dentures have it too since 2026-11-23 (step 10): their drawn rim replaces the detected one (`denture/state/dentureRim.ts`).
   *
   * It needs no flag of its own. A flag written and never read is what this feature has now had to
   * delete twice, and the state it would describe is already readable from the step itself.
   */
  /*
   * TURN THIS SCAN'S SIDES ROUND (WORKBENCH-TABS-PLAN C2; owner 2026-11-23: "it should let user choose which side is
   * top and which side is front"). The detector decides; these turn its answer round for THIS scan only - a type-wide
   * override lives on the Orient graph instead. The flip is scene state (one undo step, saved with the project), every
   * denture job carries it, and a change scans the print angles again (`useDentureRim`).
   */
  'dental.denture.flipFront': {
    role: 'secondary',
    label: (s) => (s.dentalFlip?.front ? 'Unflip front' : 'Flip front'),
    hint: () => 'Turn this scan round: the end the detector called the front becomes the back. For this scan only.',
    visible: (s) => s.mode === 'dental' && s.dentalStage === 'aligner' && s.dentalKind === 'denture',
    enabled: (s) => s.mode === 'dental' && s.dentalStage === 'aligner' && s.dentalKind === 'denture' && flipBlocked(s) === undefined,
    disabledReason: (s) => flipBlocked(s),
  },
  'dental.denture.flipTeeth': {
    role: 'secondary',
    label: (s) => (s.dentalFlip?.teeth ? 'Unflip teeth side' : 'Flip teeth side'),
    hint: () => 'Turn this scan over: the side the detector called the teeth side becomes the tissue side. For this scan only.',
    visible: (s) => s.mode === 'dental' && s.dentalStage === 'aligner' && s.dentalKind === 'denture',
    enabled: (s) => s.mode === 'dental' && s.dentalStage === 'aligner' && s.dentalKind === 'denture' && flipBlocked(s) === undefined,
    disabledReason: (s) => flipBlocked(s),
  },
  'dental.rim.enter': {
    role: 'secondary',
    /*
     * A DETECTED RIM MAY NOW BE REDRAWN (owner, 2026-11-09), and the words change with the case
     * because the two presses are not the same act. On an aligner with no proposal this starts a
     * drawing. On a detected one it REPLACES a rim that already works, and the operator is owed that
     * fact before they press it: `seedRimDraft` hands them detection's own loop as anchors, but the
     * moment they finish, the rim is rebuilt from their curve and its plane is theirs - measured at
     * 5.60 degrees from detection's axis on the reference aligner, masks agreeing in 8,919 of 9,216
     * cells (`docs/handoff-records.md#geocore-rim-from-points`). Small, and not nothing, so it is said rather
     * than discovered.
     */
    /*
     * ONE NAME, EDIT RIM (owner, 2026-11-28: "it should be edit rim, in edit rim mode, user can re-autodetect rim
     * again, edit the detected rim, or humanly define rim by hand"; docs/EDIT-WORKFLOW-PLAN.md section 7). The
     * Draw / Redraw / Define split is gone: what the mode opens on depends on the model, the name does not.
     */
    label: () => 'Edit rim',
    /*
     * DENTURES TOO, since 2026-11-23 (owner: "the drawn rim should replace the detected"; docs/ORIENT-NODES.md
     * section 10 step 10). The drawing REPLACES the detected rim for the rim strips and rim tips, so the hint says
     * that, and it opens only once the print angles are scanned: the seed is the rim that scan used.
     */
    hint: (s) => (editing(s)
      ? 'See the rim, or draw it by hand. A changed rim builds the supports again; your hand edits may be replaced'
      : s.dentalKind === 'denture'
      ? 'Edit the denture rim: drag its points, detect it again, or draw it by hand. The supports follow the rim you keep.'
      : s.dentalProposed
      ? 'See the detected rim, or draw the rim by hand instead.'
      : 'Edit the rim: drag its points, detect it again, or draw it by hand.'),
    visible: (s) => (s.mode === 'dental' && s.dentalStage === 'aligner') || (editing(s) && s.dentalKind !== 'denture'),
    enabled: (s) => (editing(s) && s.dentalKind !== 'denture' && !s.generating) || (s.mode === 'dental' && s.dentalStage === 'aligner' && Boolean(s.dentalAlignerReady)
      && (s.dentalKind !== 'denture' || (Boolean(s.dentalProposed) && !s.dentalTiltBusy))),
    disabledReason: (s) => {
      if (editing(s) && s.generating) return generatingReason;
      if (s.mode !== 'dental' || s.dentalStage !== 'aligner') return undefined;
      if (s.dentalKind === 'denture') return s.dentalAlignerReady && s.dentalProposed && !s.dentalTiltBusy ? undefined : { key: 'Wait until the print angles are checked.' };
      return s.dentalAlignerReady ? undefined : { key: 'Wait for the aligner to finish reading.' };
    },
  },
  /*
   * RIM DEFINE MODE HAS ONE TOOL, AND IT IS THE MODE ITSELF (owner, 2026-11-09).
   *
   * There were two, Place and Adjust, whose meaning flipped on whether the loop was closed: Place
   * appended to an open path and could do NOTHING to a closed one, so a seeded rim - always closed -
   * opened on a tool that could not act. The owner named the real fault: creating a rim and
   * correcting one should be the same interaction, not two modes with different rules.
   *
   * So the target decides the act (`rim/rimTarget.ts`): a handle is picked up, the drawn line takes
   * a new handle where it is pressed, bare model extends an open loop and turns the view on a closed
   * one. Every press that lands something picks it up in the same press. The old "only Place
   * places" rule went with the tools, but NOT because a release has nothing left to drop - the browser
   * fires a click on every release regardless, and judged by target alone that click appended after
   * each drag (walk `u5d`). `rimTapAt` refuses a click that travelled; that is the rule's successor.
   *
   * What the two keys cost is worth recording: P and A are gone, and nothing replaced them, because
   * a tool you cannot choose needs no shortcut.
   */
  /*
   * SNAP RIM: one click takes a whole edge loop of the model - a trim line, a crease, an opening - in place of the
   * drawing, as one undo step (geocore `edge_loop_near`, docs/EDIT-WORKFLOW-PLAN.md 7a round 12). Pressing it ARMS
   * the next click, because a button press has no point on the model to aim at; Fable and Codex both chose that over
   * reading the pointer at key time. Pressed again, or Esc, it is put down. A click that finds no loop says why and
   * leaves the drawing as it was (`useRimDrawing` `onRimPoint`).
   */
  'dental.rim.snap': {
    role: 'secondary', label: () => 'Snap rim', hint: () => 'Click an edge of the model to take its whole loop',
    pressed: (s) => s.dentalRimSnap === true,
    visible: drawingRim, enabled: drawingRim, disabledReason: never,
  },
  'dental.rim.close': {
    role: 'secondary', label: () => 'Close loop', hint: () => 'Join the last point back to the first',
    // Shown only while there is a loop left to close: a key that can never apply again is noise.
    visible: (s) => drawingRim(s) && !s.dentalRimClosed,
    enabled: (s) => rim(s) && !s.dentalRimClosed && (s.dentalRimAnchors ?? 0) >= 3,
    disabledReason: (s) => (rim(s) && !s.dentalRimClosed && (s.dentalRimAnchors ?? 0) < 3 ? { key: 'A rim needs at least three points.' } : undefined),
  },
  'dental.rim.clear': {
    role: 'secondary', label: () => 'Clear', hint: () => 'Take every point away and start the rim again',
    visible: drawingRim, enabled: (s) => rim(s) && (s.dentalRimAnchors ?? 0) > 0,
    disabledReason: (s) => (rim(s) && (s.dentalRimAnchors ?? 0) === 0 ? { key: 'There are no points to clear.' } : undefined),
  },
  /*
   * DELETE POINT acts on the anchor Adjust picked up. Shown always, enabled only with a subject, which is
   * the shape Clear and Adjust already have in this same panel - a control that vanished and came back as
   * the operator touched anchors would make the row jump under the pointer. `.danger` OUTLINE, never a
   * filled red: the house rule keeps the filled one for the mode primary, which here is Done.
   */
  'dental.rim.deletePoint': {
    role: 'destructive', shortcut: 'Delete', label: () => 'Delete point', hint: () => 'Take the picked point out of the rim',
    visible: drawingRim, enabled: (s) => rim(s) && rimDeleteReason(s) === undefined,
    disabledReason: (s) => {
      if (!rim(s)) return undefined;
      const reason = rimDeleteReason(s);
      return reason === undefined ? undefined : { key: reason };
    },
  },
  /*
   * The mode's ONE primary, and the one that refuses honestly: a drawn loop becomes a rim only once the
   * engine can fit its frame and rasterise the opening's visibility mask, which the host cannot compute.
   * `rimDoneReason` says which of the three things is in the way, in the operator's own language.
   */
  'dental.rim.done': {
    // Rim as Step 1 words it Next (`isRimStep`): one forward key, which keeps the rim in force when nothing is drawn.
    role: 'primary', label: (s) => (isRimStep(s) ? 'Next' : 'Done'),
    /*
     * THE HINT HAS TO KNOW WHICH RIM THIS IS. "turn the aligner by hand" is true only when detection
     * found nothing - the case this mode was built for. REDRAWING a rim detection did find leaves the
     * orientation standing, and `keepsManualArea` now carries the drawn rim through Next without
     * touching it, so promising a hand turn there is simply wrong.
     */
    hint: (s) => (rimStepKeeps(s) ? 'Keep this rim and go on to the print angle'
      : s.dentalKind === 'denture' ? 'Use this rim instead of the detected one; the print angles are checked again'
      : s.dentalProposed ? 'Use this rim and keep the detected orientation' : 'Use this rim, then turn the aligner by hand'),
    visible: (s) => drawingRim(s) || isRimStep(s), enabled: (s) => rimStepKeeps(s) || (rim(s) && rimDoneReason(s) === undefined),
    disabledReason: (s) => {
      if (!rim(s) || rimStepKeeps(s)) return undefined;
      const reason = rimDoneReason(s);
      return reason === undefined ? undefined : { key: reason };
    },
  },
  /*
   * DRAW THE RIM BY HAND, on an aligner whose support area was DETECTED - the explicit choice agreed by Fable and
   * Codex (docs/EDIT-WORKFLOW-PLAN.md section 7, R5). Measured on the reference aligner: Done on any drawn rim turns
   * the detected area (14,141 faces) into an area of none, because a drawn rim's area is only what is painted
   * (`src/dental/rim/seedFromContour.real.test.ts`). So the cost is said on the key, before the drawing starts.
   */
  'dental.rim.drawByHand': {
    role: 'destructive', label: () => 'Draw the rim by hand',
    hint: () => 'This replaces the detected support area; you then paint where supports may go',
    visible: (s) => rim(s) && s.dentalRimCase === 'detected', enabled: always, disabledReason: never,
  },
  /*
   * DETECT AGAIN. After Draw the rim by hand it throws the drawing away and goes back to the detected rim. On a rim
   * the operator drew before, or a denture's, it looks for the rim again and replaces the drawing ONLY when it finds
   * one (Codex's condition, round 1). On the DETECTED rim it runs detection again and says whether it found the same
   * rim (owner, 2026-11-29: it was greyed there, which read as a dead button; `src/dental/rim/detectAgain.ts`).
   *
   * IT IS NEVER OFF. Inside an Edit detour an aligner's Step 1 cannot be reached, so it used to be greyed there with
   * "Detection runs from the print angle" - the same dead key the owner reported. It now runs detection in the worker
   * there too and, when it finds a rim, names Change print angle as the way to take it; the drawing is never touched
   * (App.tsx `checkDetectedRim`). Fable and Codex both allowed "run it and name the way" (docs/EDIT-WORKFLOW-PLAN.md 7a).
   */
  'dental.rim.detect': {
    role: 'secondary', label: () => 'Detect again',
    hint: (s) => (s.dentalRimCase === 'by-hand' ? 'Throw this drawing away and go back to the detected rim'
      : s.dentalRimCase === 'detected' ? 'Run detection again and compare it with this rim'
      : 'Look for the rim again. Your drawing stays if none is found'),
    visible: rim, enabled: rim, disabledReason: never,
  },
  'dental.tool.paint': areaTool('paint', 'Paint', 'Paint dental support area anywhere on the aligner', 'P'),
  'dental.tool.erase': areaTool('erase', 'Erase', 'Erase dental support area and its tips anywhere on the aligner', 'E'),
  'dental.tool.add': areaTool('add', 'Add', 'Click the model to add a tip by hand; it snaps to a nearby suggested tip', 'A'),
  'dental.tool.select': areaTool('select', 'Select', 'Click or drag over tips to select them, then delete them', 'S', true),
});

registerStepHints({ dentalArea: { undo: 'Undo the support area change', redo: 'Redo the support area change' } });
