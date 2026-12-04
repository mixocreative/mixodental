import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { defaultDentalTuning } from '@mixo-geocore/host/dental/tuning';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { GizmoMode, ViewRequest } from './viewport/types';
import type { PrintScene, PrintUnit, SceneCommand } from '../state/project';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import type { DentalNotice } from '../dental/dentalSession';
import type { AnalysisClient } from '../workers/analysisClient';
import type { DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import type { SupportRecipe } from '../recipes/supportRecipe';
import { acceptCommands, acceptedPolicy, alignerSettings, confirmOrder, manualAreaCommands, orientOutcome, settledPolicy, tiltScanSettings, turnCommands } from '../dental/stages';
import { keepsManualArea, rowOfPose } from '../dental/flow';
import type { TiltScan } from '@mixo-geocore/host/dental/dentalTilt';
import { profileData } from '@mixo-geocore/host/dental/alignerProfiles';
import { tiltLabel } from '@mixo-geocore/host/dental/dentalTilt';
import { isDentureJob } from '../denture/jobKind';

/**
 * Step 1's print-angle search (docs/ROADMAP.md F): scanning (tilts done of total), the scan with
 * the row shown (`index`) and whether the operator chose it by hand, or why it could not run.
 */
export type DentalTiltState =
  | { status: 'scanning'; unitId: string; done: number; total: number }
  | { status: 'ready'; unitId: string; scan: Extract<TiltScan, { kind: 'scan' }>; index: number; hand: boolean; confirming: boolean }
  | { status: 'failed'; unitId: string; reason: string };

/** The tilts a profile scans (Rust `tilt::scan_steps`). */
export function tiltCount(profile: string): number {
  const { tiltRangeDeg, tiltStepDeg } = profileData(profile).pose;
  return 2 * Math.floor(tiltRangeDeg / tiltStepDeg + 1e-9) + 1;
}

/*
 * The dental flow's Steps 1 and 2 orchestration, out of App: orient a dropped aligner in the
 * analysis worker (Rust `orient_dental` for the chosen aligner type), offer the detected pose, and
 * detect the support area (Rust `propose_dental_region`) into the unit's policy. Every decision is
 * the worker's; this hook only sequences jobs, drops stale answers and dispatches the results.
 */

interface DentalFlowHost {
  analysis: () => AnalysisClient;
  dispatch: (command: SceneCommand) => void;
  send: (event: SessionEvent) => void;
  sceneRef: MutableRefObject<PrintScene>;
  sessionRef: MutableRefObject<EditSession>;
  /** The session as rendered (the hook re-orients when Step 1 switches the aligner type). */
  session: EditSession;
  setStatus: (key: string) => void;
  requestView: (kind: ViewRequest['kind']) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  unitName: (unitId: string) => string;
  /**
   * WHAT THIS CARD IS SET TO BUILD WITH (`src/recipes/`), or `undefined` for the type's own numbers.
   *
   * THE STEP SCREENS READ THE SAME SELECTION AS THE QUEUE, and that is not a convenience: a card
   * labelled "Thin" on the deck that is then opened by hand would otherwise get type defaults, and
   * the editor and the queue would be building different supports for one model - the exact
   * divergence `src/dental/stages.ts` exists to prevent. Every stage decision below takes it.
   */
  recipeFor: (unitId: string) => SupportRecipe | undefined;
}

export function useDentalFlow({ analysis, dispatch, send, sceneRef, sessionRef, session, setStatus, requestView, setGizmoMode, unitName, recipeFor }: DentalFlowHost) {
  const orientSeq = useRef(0);
  const detectionSeq = useRef(0);
  /** The pose Step 1 found for the current proposal (`orient_dental` returns it with the rim). */
  const detected = useRef<{ unitId: string; profile: string; rotation: Vector | undefined } | undefined>(undefined);
  const scanSeq = useRef(0);
  const [tilt, setTiltState] = useState<DentalTiltState | undefined>(undefined);
  const tiltRef = useRef<DentalTiltState | undefined>(undefined);
  const setTilt = useCallback((next: DentalTiltState | undefined) => { tiltRef.current = next; setTiltState(next); }, []);
  /*
   * STEP 1'S PREVIEW of the support area, held HERE AND NOT IN THE SCENE. Every `dispatch` pushes the scene
   * onto the undo stack, so detecting the area in the background would leave an undo step for something the
   * reader never did: press Undo on arriving at Step 1 and the area would vanish. The preview is drawn from
   * this, and the scene learns about it only when the reader presses Next and the step is accepted.
   */
  const previewSeq = useRef(0);
  const [areaPreview, setAreaPreview] = useState<{ unitId: string; profile: string; policy: Extract<DentalPolicy, { kind: 'two-contour' }> } | undefined>(undefined);
  const areaPreviewRef = useRef<typeof areaPreview>(undefined);
  const keepPreview = useCallback((next: typeof areaPreview) => { areaPreviewRef.current = next; setAreaPreview(next); }, []);
  /** True while the area is being detected, for the overlay on the scene. */
  const [detectingArea, setDetectingArea] = useState(false);

  /** One scan per file and aligner type: the source mesh it was made for. */
  const scanned = useRef<{ unitId: string; profile: string; source: PrintUnit['source']; tilt: DentalTiltState } | undefined>(undefined);
  const keepTilt = useCallback((next: DentalTiltState) => {
    setTilt(next);
    if (scanned.current?.unitId === next.unitId) scanned.current = { ...scanned.current, tilt: next };
  }, [setTilt]);

  /** Turns the aligner to `rotation` and lays the session's aligners out again (its footprint changed). */
  /** `hand`, when given, records whether this turn is the operator's own choice - in the SAME batch, so one undo (D6). */
  const turnTo = useCallback((unitId: string, rotation: Vector, hand?: boolean) => {
    const current = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (!current) return;
    dispatch({ type: 'batch', commands: [
      ...turnCommands(sceneRef.current.units, current, rotation),
      ...(hand === undefined || Boolean(current.orientChosen) === hand ? [] : [{ type: 'unit/orientChosen' as const, unitId, hand }]),
    ] });
  }, [dispatch, sceneRef]);
  /** The unit's print angle is the operator's own (D6): a reopen keeps its pose and never turns it to the automatic pick. */
  const handChosen = useCallback((unitId: string) => sceneRef.current.units.find((candidate) => candidate.id === unitId)?.orientChosen === 'hand', [sceneRef]);

  /** Step 1: the print-angle search, once per file, after orientation; the pick becomes the detected pose. */
  const startScan = useCallback((unit: PrintUnit, profile: string) => {
    const last = scanned.current;
    if (last && last.unitId === unit.id && last.profile === profile && last.source === unit.source) {
      setTilt(last.tilt);
      if (last.tilt.status === 'ready') {
        const rotation = last.tilt.scan.rows[last.tilt.scan.order[0]!]!.rotation;
        detected.current = { unitId: unit.id, profile, rotation };
        if (!handChosen(unit.id)) turnTo(unit.id, last.tilt.scan.rows[last.tilt.index]!.rotation);
      }
      return;
    }
    const token = ++scanSeq.current;
    const total = tiltCount(profile);
    setTilt({ status: 'scanning', unitId: unit.id, done: 0, total });
    const stale = () => scanSeq.current !== token || sceneRef.current.activeUnitId !== unit.id;
    void analysis().dentalTiltScan(`dental-tilt:${unit.id}`, unit.source, profile,
      tiltScanSettings(unit, profile, recipeFor(unit.id)),
      { key: 'Scanning print angles on {name}', vars: { name: unit.name } },
      (fraction) => { if (!stale() && tiltRef.current?.status === 'scanning') setTilt({ status: 'scanning', unitId: unit.id, done: Math.round(fraction * total), total }); },
    ).then((scan) => {
      if (stale()) return;
      if (!scan || scan.kind !== 'scan') return setTilt({ status: 'failed', unitId: unit.id, reason: scan?.reason ?? 'failed' });
      const hand = handChosen(unit.id);
      const index = hand ? rowOfPose(scan, unit.transform.rotation) ?? scan.order[0]! : scan.order[0]!;
      const ready: DentalTiltState = { status: 'ready', unitId: unit.id, scan, index, hand, confirming: false };
      scanned.current = { unitId: unit.id, profile, source: unit.source, tilt: ready };
      setTilt(ready);
      // "Detected" stays the AUTOMATIC pick even when the dial opens on the hand row: Use detected must still mean it.
      const rotation = scan.rows[scan.order[0]!]!.rotation;
      detected.current = { unitId: unit.id, profile, rotation };
      if (!hand) turnTo(unit.id, rotation);
    }, () => { if (!stale()) setTilt({ status: 'failed', unitId: unit.id, reason: 'failed' }); });
  }, [analysis, handChosen, sceneRef, setTilt, turnTo]);

  /*
   * THE DIAL FOLLOWS THE POSE WHEN SOMETHING ELSE MOVES IT (Codex R9, D6). Restore step and Undo put the pose and
   * `orientChosen` back, but this hook's dial kept saying "hand" on the old row - so Next skipped the angle check
   * on a pose the dial did not show. A pose on a scanned row sets the dial to that row; a Free transform pose (no
   * row) is left alone, since the dial cannot show it. Runs every render; it only writes when the two disagree.
   */
  useEffect(() => {
    const current = tiltRef.current;
    if (current?.status !== 'ready' || current.confirming) return;
    const unit = sceneRef.current.units.find((candidate) => candidate.id === current.unitId);
    const row = unit ? rowOfPose(current.scan, unit.transform.rotation) : undefined;
    if (row === undefined) return;
    const hand = row !== current.scan.order[0];
    if (row !== current.index || hand !== current.hand) keepTilt({ ...current, index: row, hand });
  });

  /** The Step 1 slider: the row at `index`, chosen by hand; the preview turns to its pose. */
  const chooseTilt = useCallback((index: number) => {
    const current = tiltRef.current;
    if (current?.status !== 'ready' || current.confirming || !current.scan.rows[index]) return;
    const hand = index !== current.scan.order[0];
    keepTilt({ ...current, index, hand });
    turnTo(current.unitId, current.scan.rows[index]!.rotation, hand);
  }, [keepTilt, turnTo]);

  /** Step 1: mesh check, orientation and type check of the aligner, in the analysis worker; the result lands in the session. */
  const startAligner = useCallback((unit: PrintUnit) => {
    const token = ++orientSeq.current;
    const profile = sessionRef.current.dentalProfile;
    send({ type: 'dentalLoading', unitId: unit.id });
    const stale = () => orientSeq.current !== token || sessionRef.current.dentalAligner !== 'loading' || sceneRef.current.activeUnitId !== unit.id;
    const failed = (notices: readonly DentalNotice[]) => send({ type: 'dentalOrientFailed', notices });
    if (!profile) return failed([{ kind: 'failed' }]);
    detected.current = { unitId: unit.id, profile, rotation: undefined };
    void analysis().dentalOrient(`dental-orient:${unit.id}`, unit.source, profile, { key: 'Orienting {name}', vars: { name: unit.name } }).then((result) => {
      if (stale()) return;
      const outcome = orientOutcome(unit, sceneRef.current.units, result);
      if (outcome.kind === 'failed') return failed(outcome.notices);
      /*
       * DETECTION RAN AND FOUND NO RIM, so Step 1 hands over to rim define mode instead of stopping
       * at a notice with no way on. The operator is about to draw ON this model, so frame it first;
       * without this the aligner can sit wherever the drop left it, half off screen.
       */
      if (outcome.kind === 'rim-needed') {
        requestView('fit');
        return send({ type: 'dentalRimNeeded', notices: outcome.notices });
      }
      detected.current = { unitId: unit.id, profile, rotation: outcome.rotation };
      // A hand-chosen print angle is kept: orientation still runs for the rim and notices, but does not turn it (D6).
      if (outcome.commands.length > 0 && !handChosen(unit.id)) dispatch({ type: 'batch', commands: outcome.commands });
      setGizmoMode('rotate');
      requestView('fit');
      send({ type: 'dentalOriented', proposal: outcome.proposal, notices: outcome.notices });
      // The print-angle search needs the aligner's own frame (an arch front).
      const oriented = sceneRef.current.units.find((candidate) => candidate.id === unit.id);
      if (outcome.turned && oriented) startScan(oriented, profile);
      else setTilt(undefined);
    }, () => { if (!stale()) failed([{ kind: 'failed' }]); });
  }, [analysis, dispatch, handChosen, requestView, send, sceneRef, sessionRef, setGizmoMode, setTilt, startScan]);

  /**
   * STEP 1'S RIM DETOUR, ENTERED DIRECTLY, for a row whose batch detection already answered "no rim".
   *
   * WHY THIS EXISTS (increment E4, gap-register W-02's second half). The rail's four buttons are
   * pressable now, but every press opened the MODEL at the start of its flow and threw the pressed
   * tool away (`ItemsPage`'s `onPick` ignored its argument). Pressing Rim on a row the deck has
   * already marked "No rim found. Open it and use Edit rim." therefore ran `dentalOrient` on that unit a
   * SECOND time - minutes of worker time to be told what the row already says - and only then handed
   * over to drawing. Here the press goes where the row says it goes.
   *
   * WHY ONLY THE ROWS THE DETECTOR FLAGGED. `detected?.kind === 'no-rim'` is evidence from this
   * session's own batch that the detector ran, judged the mesh usable, and found nothing to measure
   * from - which is exactly the state `startAligner` answers with `dentalRimNeeded` (see above). On
   * any other row the question is "may a rim that WAS detected be redrawn", and that is the owner's
   * to settle, not this increment's.
   *
   * WHY IT DOES NOT REPEAT THE DELETED `toolEntry`'s THREE FAULTS (`App.tsx`'s rail-press comment):
   * it never walks `backDental`, so it bypasses no confirm-and-discard guard and discards nothing;
   * it hard-codes no stage spine, because `toolsFor` gives a denture no Rim button to press; and it
   * is reached from the deck, where the unit is opened FORWARD into the flow rather than stepped
   * back through it.
   *
   * The view is fitted for the same reason the detected path fits it: the operator is about to draw
   * ON this model, and a dropped aligner can sit half off screen.
   */
  const startRimDrawing = useCallback((unit: PrintUnit) => {
    // The same two steps `startAligner` takes before its job: the stage has to be `aligner` and
    // `loading` before `dentalRimNeeded` is accepted at all (`dental/editingMode.ts`).
    ++orientSeq.current;
    send({ type: 'dentalLoading', unitId: unit.id });
    detected.current = { unitId: unit.id, profile: sessionRef.current.dentalProfile ?? '', rotation: undefined };
    requestView('fit');
    // No notices: `no-rim` is the detector's ordinary answer on a usable mesh, so there is nothing
    // about the shape to warn the operator about as they start drawing.
    send({ type: 'dentalRimNeeded', notices: [] });
  }, [requestView, send, sessionRef]);

  // Step 1 offered another aligner type (mismatch notice): orient the same aligner again with it.
  const { mode, dentalStage, dentalAligner, dentalProfile, dentalUnitId } = session;
  useEffect(() => {
    if (mode !== 'dental' || dentalStage !== 'aligner' || dentalAligner !== 'loading' || !dentalUnitId || !dentalProfile) return;
    const last = detected.current;
    if (!last || last.unitId !== dentalUnitId || last.profile === dentalProfile) return;
    const unit = sceneRef.current.units.find((candidate) => candidate.id === dentalUnitId);
    if (unit) startAligner(unit);
  }, [mode, dentalStage, dentalAligner, dentalProfile, dentalUnitId, sceneRef, startAligner]);

  /** "Use detected": restore the pose Step 1 found. */
  const useDetected = useCallback(() => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    if (!unit || !sessionRef.current.dentalProposal || sessionRef.current.dentalStage !== 'aligner') return;
    const rotation = detected.current?.unitId === unit.id ? detected.current.rotation : undefined;
    if (!rotation) return setStatus('Auto orientation is uncertain. Adjust the aligner with Free transform.');
    dispatch({ type: 'batch', commands: [
      { type: 'transform/set', unitId: unit.id, transform: { ...unit.transform, rotation } },
      ...(unit.orientChosen ? [{ type: 'unit/orientChosen' as const, unitId: unit.id, hand: false }] : []),
    ] });
    // The slider follows: back to the automatic pick.
    const current = tiltRef.current;
    if (current?.status === 'ready' && current.unitId === unit.id) keepTilt({ ...current, index: current.scan.order[0]!, hand: false });
  }, [dispatch, sceneRef, sessionRef, setStatus, keepTilt]);

  /*
   * STEP 1 SHOWS WHAT IT FOUND. The support area is detected as the step OPENS, not as it ends, so the
   * reader judging the print angle can see the rim and the area the supports will grow in.
   *
   * It is detected ONCE per aligner and type, not per rotation: the detector takes the MESH and the PROFILE
   * and nothing else, so the rim and the area are a property of the geometry and do not change when the
   * model turns. (What does change with the angle is which supports are needed, which is Step 2's work.)
   */
  useEffect(() => {
    if (session.mode !== 'dental' || session.dentalStage !== 'aligner' || session.dentalAligner !== 'ready') return;
    const unitId = session.dentalUnitId;
    const profile = session.dentalProfile;
    const unit = unitId ? sceneRef.current.units.find((candidate) => candidate.id === unitId) : undefined;
    if (!unit || !profile) return;
    // An ALIGNER's area preview: a denture reaches the same "Step 1 ready" state, and sending its profile to the
    // aligner's area finder failed with "unknown aligner profile" on screen, once per scan (found 2026-11-23 by the
    // app side-label check, which a flip ran twice). A denture has no aligner area to preview.
    if (isDentureJob(profile)) return;
    // Already held, or already in the scene from a step the reader has been through before.
    const held = areaPreviewRef.current;
    if (held?.unitId === unit.id && held.profile === profile) return;
    if (unit.dental?.kind === 'two-contour' && unit.dental.profileId === profile) return;
    const seq = ++previewSeq.current;
    setDetectingArea(true);
    void analysis().dentalRegion(`dental-region-preview:${unit.id}`, unit.source, profile,
      { key: 'Detecting dental support area on {name}', vars: { name: unitName(unit.id) } }).then((region) => {
      if (previewSeq.current !== seq) return;
      setDetectingArea(false);
      if (!region || region.kind !== 'proposal') return;
      const proposal = sessionRef.current.dentalProposal;
      if (!proposal) return;
      const { structure } = alignerSettings(unit, profile, recipeFor(unit.id));
      keepPreview({ unitId: unit.id, profile, policy: { kind: 'two-contour', profileId: profile, rim: proposal.rim, region, stamps: [], tuning: defaultDentalTuning(profile), structure } });
    }, () => { if (previewSeq.current === seq) setDetectingArea(false); });
  }, [session.mode, session.dentalStage, session.dentalAligner, session.dentalUnitId, session.dentalProfile,
    analysis, sceneRef, sessionRef, unitName, keepPreview]);

  /** Step 1 Next: detect the support area for the chosen type, or open Step 2 empty for painting. */
  const next = useCallback(() => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    const { dentalProposal: proposal, dentalProfile: profile } = sessionRef.current;
    if (!unit || sessionRef.current.dentalStage !== 'aligner' || sessionRef.current.dentalAligner !== 'ready') return;
    /*
     * A HAND-DRAWN RIM GOES STRAIGHT ON. There is no proposal - rim define mode cleared it, and Done
     * does not fabricate one, because `DentalDiagnostics` are measurements a drawn rim has no honest
     * value for. Done has already stored the rim as the unit's manual-area policy, so everything Next
     * would otherwise compute is in place.
     *
     * THE TEST IS THE SCENE, NOT A SESSION FLAG. This read `dentalRimOwn`, a session boolean, and that
     * was wrong the moment Step 1 could reopen the mode: reopening a saved rim and then pressing Cancel
     * clears the flag, and an aligner with a perfectly good drawn rim would have been stranded here all
     * over again. `isManualArea` asks the unit instead, which is where the answer actually lives and
     * what survives Cancel, a reopen and a reload.
     *
     * It names the drawn-rim case exactly. The other manual-area policy - detection found a rim but no
     * area - is set further down this same function, so that aligner always has a proposal and never
     * reaches this branch.
     *
     * Step 2 opens empty for them to paint, which is the same ending an aligner reaches when detection
     * finds a rim but no area. Without this branch the mode moved the dead end one screen later - Done
     * saved the rim and Next then said "no aligner opening was found". Walk `u5i` is why that cannot
     * return, and `u5k` is why reopening cannot bring it back.
     */
    /*
     * THE UNIT'S OWN RIM WINS, AND `!proposal` IS WHY IT DID NOT. `dentalRimDefined` keeps the
     * proposal, so REDRAWING a rim detection had found left one in hand - this branch was skipped, and
     * the two-contour branch below rebuilt the policy from `proposal.rim` and the detected region,
     * overwriting the loop the operator had just drawn and dropping their paint with it. The button
     * promised the opposite. `u9b`/`u9c` covered entry and Cancel, never Done then Next.
     *
     * The profile is the guard that `!proposal` was standing in for. Detection is worth re-running
     * when the aligner TYPE changed, because a different type may find an area where this one found
     * none; it is never worth re-running to overwrite the operator. So: a manual area of the CURRENT
     * type goes straight on, whoever made it, and a type change still falls through to detection.
     *
     * It fixes the re-accept path too. Coming Back from Step 2 and pressing Next used to reach the
     * no-area branch again, which rebuilt the policy with no stamps and wiped the painted area - W-01's
     * class. That branch is no longer reached for an unchanged type.
     */
    if (keepsManualArea(unit, profile)) {
      send({ type: 'acceptDentalOrientation', noArea: true });
      requestView('bottom');
      return;
    }
    /*
     * Orientation found no opening, so there is nothing to build a support area from - and the answer
     * is now in the same dock, not somewhere else entirely. This used to send the operator away ("Go
     * Back and choose another file, or Exit") from a screen that had, since this feature shipped, a
     * perfectly good way forward sitting unmentioned.
     */
    if (!proposal || !profile) return setStatus('No aligner opening was found. Press Edit rim to mark it by hand, or go Back and choose another file.');
    const detection = ++detectionSeq.current;
    // The preview already detected this aligner's area as the step opened; Next does not detect it twice.
    const held = areaPreviewRef.current;
    const ready = held?.unitId === unit.id && held.profile === profile ? held.policy.region : undefined;
    if (!ready) setStatus('Finding the rim and the support area…');
    void (ready ? Promise.resolve(ready) : analysis().dentalRegion(`dental-region:${unit.id}`, unit.source, profile,
      { key: 'Detecting dental support area on {name}', vars: { name: unitName(unit.id) } })).then((region) => {
      if (detectionSeq.current !== detection ||
        sceneRef.current.units.find((candidate) => candidate.id === unit.id) !== unit ||
        sessionRef.current.dentalStage !== 'aligner' || sessionRef.current.dentalProposal !== proposal) return;
      if (!region || region.kind !== 'proposal') {
        // No area detected: Step 2 opens empty, with its message; Next stays off until something is marked.
        // Owner decision: paint may create the area from scratch, only because detection found none.
        // THE PAINT IS CARRIED, as it is everywhere else a policy is replaced (`useRimDrawing` does the
        // same). Reaching here with stamps means the type changed under a painted area; dropping them
        // would be W-01 again, and the paint is the operator's work, not a function of the rim.
        dispatch({ type: 'batch', commands: manualAreaCommands(unit, profile, proposal.rim, recipeFor(unit.id)) });
        send({ type: 'acceptDentalOrientation', noArea: true });
        requestView('bottom');
        return;
      }
      // A new aligner (or one whose type changed) starts from its type's Step 3 settings and
      // Tree/Brace switches; once set, the operator's own choices are kept - including the painted
      // area and the tuning, which this used to discard in silence (`keptDentalWork` says why).
      const policy = acceptedPolicy(unit, profile, proposal.rim, region, recipeFor(unit.id));
      // The tilt CHECK is judged with the settings this aligner will be built with, so it asks
      // `stages` for the same ones the policy above was made from rather than re-deriving them.
      const { settings } = alignerSettings(unit, profile, recipeFor(unit.id));
      /*
       * THE AREA GOES BACK WITH THE TUNING IT WAS DRAWN FOR, when the orientation did not move.
       *
       * `policy` above carries the operator's kept tuning over a FRESHLY DETECTED region, and those
       * two only mean anything together: the number is the shape of a strip, not a setting read
       * later. A policy that disagrees with itself places no tips at all -- measured on case-001,
       * nudging Area width and then pressing Back and Next took the preview from 104 tips to ZERO,
       * with the stamps and the number both still stored and the preview reporting itself ready.
       *
       * Only when nothing moved. `angleMovedDeg` is a number exactly when the tilt confirm settled
       * on a different row and `turnTo` has turned the aligner, and a turn really does invalidate
       * the area it was detected for. The tilt CHECK still runs against the detected region above,
       * so this never hands the checker an area from before a turn.
       */
      const accept = (angleMovedDeg?: number, angleCheck?: 'none-held' | 'failed') => {
        const settled = settledPolicy(unit, profile, policy, angleMovedDeg);
        dispatch({ type: 'batch', commands: acceptCommands(unit, profile, settled, recipeFor(unit.id)) });
        send({ type: 'acceptDentalOrientation', ...(angleMovedDeg === undefined ? {} : { angleMovedDeg }), ...(angleCheck === undefined ? {} : { angleCheck }) });
        requestView('bottom');
      };
      // The print-angle confirm: the automatic pick is built for real; a hand-chosen tilt is kept as chosen.
      const current = tiltRef.current;
      if (current?.status !== 'ready' || current.unitId !== unit.id || current.hand) return accept();
      const { scan } = current;
      const from = scan.order.indexOf(current.index);
      const order = confirmOrder(scan.order, from);
      keepTilt({ ...current, confirming: true });
      setStatus('Checking the print angle…');
      const settled = (confirmed: number | undefined) => {
        const latest = tiltRef.current;
        if (latest?.status === 'ready' && latest.unitId === unit.id) keepTilt({ ...latest, confirming: false });
        if (detectionSeq.current !== detection || sessionRef.current.dentalStage !== 'aligner') return false;
        if (confirmed === undefined || order[confirmed] === current.index) return true;
        const index = order[confirmed]!;
        keepTilt({ ...current, index, confirming: false });
        turnTo(unit.id, scan.rows[index]!.rotation);
        return true;
      };
      void analysis().dentalConfirmTilt(`dental-confirm:${unit.id}`, { mesh: unit.source, dental: policy, settings, labelText: 'A' },
        order.map((index) => scan.rows[index]!.rotation), { key: 'Checking the print angle of {name}', vars: { name: unitName(unit.id) } }).then((result) => {
        const confirmed = result?.confirmed;
        if (!settled(confirmed)) return;
        /*
         * THREE OUTCOMES, THREE ANSWERS (audit MIXO-02). `confirmed` is the index of the first tilt
         * whose build holds; `undefined` means NONE of the tried set did, and the pick stays. Until
         * now that case, and a rejected check, both called `accept()` exactly as the confirmed case
         * does - so the one place the app knows its central claim failed for this model said nothing.
         */
        const moved = confirmed !== undefined && confirmed > 0 ? Number(tiltLabel(scan.rows[order[confirmed]!]!.tiltDeg)) : undefined;
        accept(moved, confirmed === undefined ? 'none-held' : undefined);
      }, () => { if (settled(undefined)) accept(undefined, 'failed'); });
    }, () => { if (detectionSeq.current === detection) setStatus('The rim could not be found, so no support area was made. Press Edit rim to draw it by hand.'); });
  }, [analysis, dispatch, keepTilt, requestView, send, sceneRef, sessionRef, setStatus, turnTo, unitName]);

  /** Exit: whatever Step 1 or Step 2 still reads or detects is dropped. */
  const invalidate = useCallback(() => {
    orientSeq.current += 1;
    detectionSeq.current += 1;
    scanSeq.current += 1;
    previewSeq.current += 1;
    setDetectingArea(false);
    keepPreview(undefined);
    // A scan cut short is not kept: the aligner is scanned again when Step 1 sees it next.
    if (tiltRef.current?.status === 'scanning') setTilt(undefined);
  }, [setTilt, keepPreview]);

  /** Free transform is confirmed: the operator's own rotation is kept, so Next does not turn the aligner back to the scanned row. */
  const markHand = useCallback(() => {
    const current = tiltRef.current;
    if (current?.status === 'ready') keepTilt({ ...current, hand: true });
    const unitId = sceneRef.current.activeUnitId;
    if (unitId && !handChosen(unitId)) dispatch({ type: 'unit/orientChosen', unitId, hand: true });
  }, [keepTilt, dispatch, handChosen, sceneRef]);

  return { startAligner, startRimDrawing, useDetected, next, invalidate, tilt, chooseTilt, markHand, areaPreview, detectingArea };
}
