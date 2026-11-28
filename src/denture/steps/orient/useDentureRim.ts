import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import { withDentalMesh } from '@mixo-geocore/host/dental/dentalEngine';
import type { PrintScene, PrintUnit, SceneCommand } from '../../../state/project';
import type { SurfacePath } from '../../../core/surfacePath/path';
import { resamplePath } from '../../../core/surfacePath/resample';
import { pathProblems } from '../../../core/surfacePath/validate';
import { RIM_SAMPLE_SPACING_MM, projectOntoMesh, type RimSession } from '../../../dental/rim/drawnRim';
import { seedDentureRimDraft } from '../../../dental/rim/seedFromDetected';
import { rimProblemText } from '../../../dental/rim/rimStepText';
import type { DentureClient } from '../../engine/dentureClient';
import { engineCaseFlip } from '../../state/caseFlip';

/*
 * ONE JOB: a denture's drawn rim in Step 1 (docs/ORIENT-NODES.md section 10 step 10; owner 2026-11-23: "the drawn
 * rim should replace the detected"). The drawing tool itself is the aligner's (`src/dental/rim/`, one tool); this
 * hook is only what differs for a denture:
 *   - ENTER seeds the drawing from the operator's own earlier rim, else from DETECTION's rim (a worker job, since
 *     the denture rim lives in the engine's analysis, not on the unit);
 *   - DONE lays the drawing on the surface and stores it on the unit (`dentureRim/set`, one undo step);
 *   - a changed drawn rim - Done, Undo, Redo, Restore - SCANS THE PRINT ANGLES AGAIN: the rim decides the rim tips,
 *     and the tips decide the angle, so an angle picked on the old rim would be a stale answer on screen.
 */
export function useDentureRim({ client, dispatch, send, sceneRef, sessionRef, session, setStatus, rescan }: {
  client: () => DentureClient;
  dispatch: (command: SceneCommand) => void;
  send: (event: SessionEvent) => void;
  sceneRef: MutableRefObject<PrintScene>;
  sessionRef: MutableRefObject<EditSession>;
  session: EditSession;
  setStatus: (key: string, vars?: Record<string, string | number>, other?: string) => void;
  /** Step 1's scan (`useDentureOrient.start`). */
  rescan: (unit: PrintUnit) => void;
}) {
  const unitOf = useCallback((unitId: string | undefined) => sceneRef.current.units.find((candidate) => candidate.id === unitId), [sceneRef]);

  /** Detection's rim of `unit` as a seeded drawing, or undefined when it found none; rejects when it could not run. */
  const detectedSeed = useCallback((unit: PrintUnit, profile: string) =>
    client().detectedRim(unit.id, unit.source, profile, { key: 'Reading the rim of {name}', vars: { name: unit.name } }, engineCaseFlip(unit))
      .then((found) => (found ? seedDentureRimDraft(found.lines, found.normal) : undefined)), [client]);

  /*
   * EDIT RIM: open the mode on the RIM IN FORCE - the operator's stored rim, else detection's - and on nothing else
   * (owner, 2026-11-28; docs/EDIT-WORKFLOW-PLAN.md section 7). A drawing left from an earlier visit is gone: Cancel
   * discards it now, so the mode never reopens on an old trace beside the rim in force.
   */
  const enter = useCallback(() => {
    const unit = unitOf(sessionRef.current.dentalUnitId);
    const profile = sessionRef.current.dentalProfile;
    if (!unit || !profile) return;
    if (unit.dentureRim) {
      dispatch({ type: 'rim/set', unitId: unit.id, path: unit.dentureRim.path, seeded: true });
      return send({ type: 'dentalRimReopen', rimCase: 'edit' });
    }
    if (unit.rimDraft) dispatch({ type: 'rim/clear', unitId: unit.id });
    setStatus('Reading the detected rim…');
    void detectedSeed(unit, profile).then((seeded) => {
      // Left Step 1 or moved to another unit while it ran: the answer is for a screen nobody is on.
      if (sessionRef.current.dentalStage !== 'aligner' || sessionRef.current.dentalUnitId !== unit.id) return;
      if (seeded) dispatch({ type: 'rim/set', unitId: unit.id, path: seeded, seeded: true });
      send({ type: 'dentalRimReopen', rimCase: seeded ? 'edit' : 'none-found' });
      setStatus(seeded ? 'Drag the points to move the rim; press the line to add one.' : 'No rim was detected on this denture. Place points along the rim, then press Done.');
    }, () => setStatus('The detected rim could not be read. Press Edit rim again.'));
  }, [detectedSeed, dispatch, send, sessionRef, setStatus, unitOf]);

  /**
   * Detect again, inside Edit rim: detection's rim replaces the drawing ONLY when it finds one (Codex's condition,
   * round 1); otherwise the drawing stays and the line says so.
   */
  const detectAgain = useCallback(() => {
    const unit = unitOf(sessionRef.current.dentalUnitId);
    const profile = sessionRef.current.dentalProfile;
    if (!unit || !profile) return;
    setStatus('Reading the detected rim…');
    void detectedSeed(unit, profile).then((seeded) => {
      if (sessionRef.current.dentalStage !== 'rim' || sessionRef.current.dentalUnitId !== unit.id) return;
      if (!seeded) return setStatus('No rim was found. Your drawing is kept.');
      dispatch({ type: 'rim/set', unitId: unit.id, path: seeded });
      setStatus('Rim detected again. Drag the points to move it, or press Done to use it.');
    }, () => setStatus('The detected rim could not be read. Your drawing is kept.'));
  }, [detectedSeed, dispatch, sessionRef, setStatus, unitOf]);

  /** Done: the drawing, laid on the surface, becomes the unit's rim; the draft goes, Step 1 takes it from there. */
  const done = useCallback((unit: PrintUnit, path: SurfacePath) => {
    const problem = pathProblems(path)[0];
    if (problem) return setStatus(rimProblemText(problem));
    const resampled = withDentalMesh(unit.source, (engine, mesh) => resamplePath(path, RIM_SAMPLE_SPACING_MM, projectOntoMesh(engine as unknown as RimSession, mesh)));
    if (!resampled || resampled.points.length < 2) return setStatus('Place at least two points along the rim.');
    dispatch({ type: 'batch', commands: [
      { type: 'dentureRim/set', unitId: unit.id, rim: { path, points: resampled.points.map((p) => [p[0], p[1], p[2]]) } },
      { type: 'rim/clear', unitId: unit.id },
    ] });
    send({ type: 'dentalRimDefined' });
    setStatus('Rim saved. Checking the print angles again with your rim…');
  }, [dispatch, send, setStatus]);

  // The re-scan. Keyed by unit, so moving to another denture is not mistaken for a changed rim.
  const unitId = session.dentalUnitId;
  const unitNow = unitOf(unitId);
  // The rim AND the flip: either changes the rim tips, and the tips decide the angle. One object per change, so a
  // reference compare sees every Done, Undo and Redo of either.
  const rimNow = unitNow ? `${JSON.stringify(unitNow.dentureRim ?? null)}|${JSON.stringify(unitNow.dentureFlip ?? null)}` : undefined;
  const seen = useRef<{ unitId: string | undefined; rim: unknown }>({ unitId, rim: rimNow });
  const ready = session.mode === 'dental' && session.dentalStage === 'aligner' && session.dentalAligner === 'ready';
  useEffect(() => {
    const before = seen.current;
    seen.current = { unitId, rim: rimNow };
    if (before.unitId !== unitId || before.rim === rimNow || !ready) return;
    const unit = unitOf(unitId);
    if (unit) rescan(unit);
  }, [ready, rescan, rimNow, unitId, unitOf]);

  return { enter, done, detectAgain };
}
