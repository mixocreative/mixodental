import { useCallback } from 'react';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import { withDentalMesh } from '@mixo-geocore/host/dental/dentalEngine';
import { inverseTransformDirection, inverseTransformPoint } from '@mixo-geocore/host/state/transform';
import { appendAnchor, closePath, emptyPath, hasAnchor, removeAnchor, type SurfaceAnchor, type SurfacePath } from '../../core/surfacePath/path';
import type { Message } from '../../i18n';
import type { DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import type { PrintScene, PrintUnit, SceneCommand } from '../../state/project';
import { presetCommands } from '../stages';
import type { SupportRecipe } from '../../recipes/supportRecipe';
import { manualAreaPolicy } from '../manualArea';
import { drawnRim } from './drawnRim';
import { rimProblemText } from './rimStepText';
import { closesLoop } from './rimDraftGeometry';
import { snapLoop, snapToLoops } from './snapLoop';
import { contourLoops } from './contourLoop';
import { faceMaskContourSegments } from '../../components/viewport/faceMaskOverlay';

/*
 * What rim define mode DOES: the edits the viewport and the dock make to the drawing, and Done.
 *
 * Here rather than in `App.tsx` so that the whole of rim define mode lives under `src/dental/rim/` -
 * its words, its dock, its geometry, its engine call and its actions - and App keeps a call site
 * instead of the feature. The one piece outside is `RimDraftLayer`, which belongs with the other
 * viewport layers.
 *
 * The two edits are ordinary scene commands, which is the whole reason the drawing is scene state: the
 * app's own history undoes an anchor the way it undoes anything else, and the mode needs no private
 * undo stack that could interleave with it.
 */
export function useRimDrawing({ session, scene, dispatch, send, setStatus, recipeFor, dentureDone, areaPreview }: {
  /** Live refs, not state: a pointer handler must read what is true NOW, not what it closed over. */
  session: { readonly current: EditSession };
  scene: { readonly current: PrintScene };
  dispatch: (command: SceneCommand, edit?: string) => void;
  send: (event: SessionEvent) => void;
  setStatus: (key: string, vars?: Message['vars'], other?: string) => void;
  /**
   * The card's support recipe (`src/recipes/`), or `undefined` for the type's own numbers.
   *
   * Done lands in the SAME place a detected rim does and must set the same Step 3 numbers - that is
   * why this hook calls `presetCommands` at all. Leaving it out here would mean a model whose rim
   * was drawn by hand quietly ignored the recipe its card is labelled with.
   */
  recipeFor: (unitId: string) => SupportRecipe | undefined;
  /**
   * Done on a DENTURE (`src/denture/steps/orient/useDentureRim.ts`): its drawn rim is stored on the unit and replaces
   * the detected one, instead of becoming an aligner's `DentalRim` and area policy. Undefined: aligners only.
   */
  dentureDone?: { active: () => boolean; done: (unit: PrintUnit, path: SurfacePath) => void };
  /**
   * The detected area shown on this unit before it is the unit's own - Step 1's preview, which is what Edit rim
   * draws there (`UnitObject` reads `unit.dental ?? dentalAreaPreview` the same way). Snap rim takes its loops.
   * Walk u9b3 failed until this was passed: `unit.dental` alone is empty at Step 1.
   */
  areaPreview?: (unitId: string) => DentalPolicy | undefined;
}) {
  /** Only while the mode is open: a stale pointer event must not edit a drawing nobody is looking at. */
  const drawing = () => session.current.mode === 'dental' && session.current.dentalStage === 'rim';

  /**
   * Place: one hit on the model becomes one anchor.
   *
   * A hit ON THE FIRST ANCHOR closes the loop instead of adding another, because that is the gesture
   * every drawing program uses to finish a shape - and Close loop is the button beside it, as the
   * house rule requires. A closed loop takes no more anchors: `appendAnchor` refuses, and refusing
   * quietly is right, since the operator can see the loop is shut.
   */
  const onRimPoint = useCallback((unitId: string, point: [number, number, number], normal: [number, number, number]) => {
    if (!drawing()) return;
    const unit = scene.current.units.find((candidate) => candidate.id === unitId);
    if (!unit) return;
    // Unit-local, like every anchor: the drawing survives the model being moved or turned later.
    const anchor: SurfaceAnchor = {
      position: inverseTransformPoint(unit.transform, point),
      normal: inverseTransformDirection(unit.transform, normal),
    };
    /*
     * SNAP RIM ARMED: the click takes the whole edge loop nearest it and REPLACES the drawing, as one scene command, so
     * one Undo brings the drawing back. A one-shot engine session, like Done's - it is one press. A refusal changes
     * nothing, says why, and stays armed so the next click can land nearer an edge.
     */
    if (session.current.dentalRimSnap) {
      // The detected loops first (round 13: on real scans the mesh's own creases almost never close), the mesh after.
      const area = unit.dental ?? areaPreview?.(unitId);
      const region = area?.kind === 'two-contour' ? area.region : undefined;
      const detected = region && snapToLoops([region.outerEdges, region.openingEdges]
        .flatMap((pairs) => contourLoops(faceMaskContourSegments(unit.source, pairs))), anchor.position, anchor.normal);
      const outcome = detected
        ?? withDentalMesh(unit.source, (engine, mesh) => snapLoop(engine as never, mesh, unit.source.positions, anchor.position, anchor.normal));
      if (outcome.kind === 'refused') {
        return setStatus(outcome.code === 'no-edge-near' ? 'No edge is near that point. Click closer to an edge of the model.'
          : outcome.code === 'edge-not-a-loop' ? 'That edge does not close into one loop. Draw this part by hand.'
          : 'The edge could not be read. Draw this part by hand.');
      }
      dispatch({ type: 'rim/set', unitId, path: outcome.path });
      send({ type: 'setDentalRimSnap', armed: false });
      send({ type: 'setDentalRimSelected', at: undefined });
      return setStatus('The rim follows that edge loop now. Undo brings your drawing back.');
    }
    const path = unit.rimDraft ?? emptyPath();
    const next = closesLoop(path, anchor.position) ? closePath(path) : appendAnchor(path, anchor);
    if (!next) return;
    dispatch({ type: 'rim/set', unitId, path: next });
  }, [areaPreview, dispatch, scene, send, session, setStatus]);

  /**
   * Adjust picks an anchor up: the press that starts a drag is also the one that chooses the subject of
   * Delete point. One gesture, two uses, and no third tool in a mode whose whole job is a single loop.
   *
   * The ring this leaves SURVIVES A VIEW TURN, which is why the selection is not dropped on a press over
   * bare surface. A rim runs all the way round a shell, so the operator turns the model constantly to
   * reach the far side; a selection that fell off every time they looked from another angle would make
   * Delete point unusable exactly where it is needed most.
   */
  const onRimSelect = useCallback((at: number | undefined) => {
    if (!drawing()) return;
    send({ type: 'setDentalRimSelected', at });
  }, [send, session]);

  /**
   * DELETE POINT: the picked anchor leaves the drawing, and the ring with it.
   *
   * `removeAnchor` refuses to take the third anchor out of a closed loop - opening the loop silently
   * would throw away what the operator meant by closing it - and the dock has already said so on the
   * greyed button. Reaching the refusal here means the drawing changed underfoot, so it is answered
   * rather than swallowed.
   */
  const onRimDeletePoint = useCallback(() => {
    if (!drawing()) return;
    const unitId = session.current.dentalUnitId;
    const at = session.current.dentalRimSelected;
    const unit = scene.current.units.find((candidate) => candidate.id === unitId);
    const path = unit?.rimDraft;
    if (!unitId || !path || at === undefined || !hasAnchor(path, at)) return;
    const next = removeAnchor(path, at);
    if (!next) return setStatus('A closed rim needs at least three points. Press Clear to start this rim again.');
    dispatch({ type: 'rim/set', unitId, path: next });
    // Nothing is picked once the picked thing is gone: a ring left on the anchor that shuffled into its
    // index would point at a point the operator never chose.
    send({ type: 'setDentalRimSelected', at: undefined });
  }, [dispatch, scene, send, session, setStatus]);

  /** Adjust: the whole drawing as the drag left it, stored in one command and so undone in one. */
  const onRimPath = useCallback((unitId: string, path: SurfacePath) => {
    if (!drawing()) return;
    dispatch({ type: 'rim/set', unitId, path });
  }, [dispatch, session]);

  /**
   * DONE: the drawing becomes the aligner's rim, and Step 1 takes it from there.
   *
   * The engine is asked in a ONE-SHOT session (`withDentalMesh` loads the mesh, runs, frees
   * everything). This happens once on a button press; the alternative is holding a second copy of the
   * model for the life of the app against a call that may never come again.
   *
   * What lands is a `manualAreaPolicy`: the rim is the operator's, and there is no detected area to go
   * with it - but the operator's PAINT is carried across, because redrawing a boundary is no reason to
   * delete the area they marked by hand (see `manualAreaPolicy`). The same presets a detected rim sets are set here, through the same exported function, so
   * the two ways into Step 1 cannot drift apart. The draft is cleared - it has become the rim, and a
   * leftover drawing would be shown over the thing it turned into.
   *
   * EVERY REFUSAL SAYS SOMETHING. The dock already refuses Done for most of these before the press, so
   * reaching one here means something changed underfoot - which is exactly when silence is worst.
   */
  const onRimDone = useCallback(() => {
    if (!drawing()) return;
    const unitId = session.current.dentalUnitId;
    const unit = scene.current.units.find((candidate) => candidate.id === unitId);
    const profile = session.current.dentalProfile;
    const draft = unit?.rimDraft;
    if (!unit || !unitId || !profile || !draft) return;
    /*
     * DONE ON AN UNTOUCHED SEED CHANGES NOTHING (Fable's condition, docs/EDIT-WORKFLOW-PLAN.md R5). The seed IS the
     * rim in force, and rebuilding it from its own handles is not lossless - a drawn rim sets its own plane - so a
     * look-and-Done must not quietly move the area. The first edit clears `rimDraftSeeded`.
     */
    if (unit.rimDraftSeeded === true) {
      dispatch({ type: 'rim/clear', unitId });
      send({ type: 'backDental' });
      return setStatus('The rim is unchanged.');
    }
    if (dentureDone?.active()) return dentureDone.done(unit, draft);
    /*
     * A DETECTED AREA IS REPLACED ONLY BY THE EXPLICIT CHOICE. `manualAreaPolicy` below is told `detectedArea = false`,
     * which skips its `DetectedAreaExistsError` guard - safe only because the one way to a drawing over a detected
     * area is "Draw the rim by hand" (case `by-hand`), whose key says the area is replaced. In case `detected` there
     * is no drawing and Done is not on screen; refusing here keeps that true if a key ever slips through.
     */
    if (session.current.dentalRimCase === 'detected') return;
    const replacesDetected = session.current.dentalRimCase === 'by-hand';

    const outcome = withDentalMesh(unit.source, (engine, mesh) => drawnRim(engine as never, mesh, draft, profile, false, unit.source.positions));

    if (outcome.kind === 'unusable') return setStatus(rimProblemText(outcome.problem));
    if (outcome.kind === 'empty') return setStatus('Place at least three points, then close the loop.');
    if (outcome.kind === 'refused') return setStatus('This rim could not be built from the points as drawn. Move a point and try again.');

    dispatch({ type: 'batch', commands: [
      ...presetCommands(unit, profile, recipeFor(unitId)),
      // The operator's paint survives the redraw: it is their work, and it is not a function of the rim.
      { type: 'dental/set', unitId, policy: manualAreaPolicy(outcome.rim, false, profile, unit.dental?.stamps ?? []) },
      { type: 'rim/clear', unitId },
    ] });
    send({ type: 'dentalRimDefined' });
    /*
     * The side is the one thing the engine will not guess at, so it is said out loud rather than left
     * to a flip control that does not exist yet. The operator can turn the aligner over in Step 1 and
     * look; a silent wrong side would put every support on the fitting surface.
     */
    setStatus(outcome.sideUncertain
      ? 'Rim saved, but which way the opening faces was unclear. Check the aligner is the right way up before going on.'
      : replacesDetected
      ? 'Rim saved. It replaces the detected support area: paint where supports may go in the next step.'
      : 'Rim saved.');
  }, [dentureDone, dispatch, scene, send, session, setStatus]);

  /*
   * THE DOCK'S KEYS, pressed. Moved here from `App.tsx`'s `runCommand` switch (2026-11-30, rounds 17 - Fable and Codex
   * agree) so a change to what Edit rim's keys do is made in Edit rim's own folder, not beside every other step's cases.
   * It needed nothing this hook was not already handed. Detect again, Edit rim and Draw the rim by hand stay in App:
   * they reach the worker and the step flow, which this hook is not given.
   */
  const onRimCommand = useCallback((id: RimCommandId) => {
    switch (id) {
      // Arms or puts down the next click (`onRimPoint` does the snapping).
      case 'dental.rim.snap': return send({ type: 'setDentalRimSnap', armed: !session.current.dentalRimSnap });
      case 'dental.rim.close': {
        const unit = scene.current.units.find((candidate) => candidate.id === session.current.dentalUnitId);
        const closed = unit?.rimDraft && closePath(unit.rimDraft);
        if (unit && closed) dispatch({ type: 'rim/set', unitId: unit.id, path: closed });
        return;
      }
      case 'dental.rim.deletePoint': return onRimDeletePoint();
      // Done: the drawing becomes the rim, and Step 1 takes it from there.
      case 'dental.rim.done': return onRimDone();
      case 'dental.rim.clear': {
        const unitId = session.current.dentalUnitId;
        if (unitId) dispatch({ type: 'rim/clear', unitId });
        /*
         * AND THE PICK GOES WITH THE POINTS. `rimDeleteReason` only bounds-checks the picked index, so
         * a pick left behind by Clear reads as "nothing picked" while the drawing is empty and comes
         * BACK the moment enough new points exist to fill its index - Delete point then lights up
         * aimed at a point the operator never touched (walk `u5e2`). The Adjust button used to reset
         * the pick as a side effect of choosing a tool; with the tools gone, Clear has to say so itself.
         */
        send({ type: 'setDentalRimSelected', at: undefined });
        return;
      }
    }
  }, [dispatch, onRimDeletePoint, onRimDone, scene, send, session]);

  return { onRimPoint, onRimPath, onRimSelect, onRimCommand };
}

/** The keys of Edit rim's dock that this hook presses (`onRimCommand`). */
export type RimCommandId = 'dental.rim.snap' | 'dental.rim.close' | 'dental.rim.clear' | 'dental.rim.deletePoint' | 'dental.rim.done';
