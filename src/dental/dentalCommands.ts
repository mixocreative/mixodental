/**
 * The buttons of the dental flow: label, hint, shortcut, when each shows, when it is greyed and why (`registerCommands`),
 * plus its undo/redo step hints. What a press DOES is in App.tsx and the step hooks (docs/STEPS.md). Importing this
 * module registers the rows; editingMode.ts imports it, so the app entry and the test setup still need only that.
 * The denture rows register first (the import below), as they did when this table lived in editingMode.ts.
 */
import '../denture/state/dentureCommands';
import { entryReason, generatingReason, heavyReason, registerCommands, registerStepHints, type Command, type UiState } from '@mixo-geocore/editing/commands';
import { rimDeleteReason, rimDoneReason } from './rim/rimStepText';
import type { EditTool } from '@mixo-geocore/editing/types';
import { kindText } from '../denture/kindText';
import { onBench } from '../bench/benchScene';
import { flowEndsAtExport } from '../scenes/sceneMap';
import { area, detour, drawingRim, editing, flipBlocked, isRimStep, reviewing, rim, rimStepKeeps } from './dentalPredicates';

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
