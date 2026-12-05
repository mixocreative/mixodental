/**
 * The session vocabulary of the dental flow: its stages, notices, events and gestures, and the `declare module` blocks that
 * add its fields, tools, events and command ids to the shared editor (mixo-geocore editing/*). Types only - no code.
 * Split out of editingMode.ts 2026-12-05; `denture/state/dentureStages.ts` imports `DentalStage` from here, which
 * ends the type cycle it had with editingMode.ts.
 */
import type { EditGesture } from '@mixo-geocore/editing/gesture';
import type { EditSession } from '@mixo-geocore/editing/session';
import type { EditTool, StatusMessage } from '@mixo-geocore/editing/types';
import type { DentalProposal } from '@mixo-geocore/host/dental/dental';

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

export type Proposal = Extract<DentalProposal, { kind: 'proposal' }>;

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
  | { kind: 'dental-rim'; selected: number | undefined; notices: readonly DentalNotice[]; rimCase: EditSession['dentalRimCase']; snap: boolean; /** Rim as Step 1 (`isRimStep`): its keys are Back and Next, not Cancel and Done. */ stepOne: boolean }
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
