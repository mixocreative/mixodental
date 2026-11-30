// Copyright (c) Mixo Creative.

import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import type { Message } from '../i18n';
import type { PrintScene, SceneCommand } from '../state/project';
import type { AnalysisClient } from '../workers/analysisClient';
import { rotationFromPose, type FlatBase } from './layFlat';

/** The face Lay flat would put down, as the viewport's face tint takes it: one byte per triangle of that model. */
export interface LayFlatPreview { readonly unitId: string; readonly mask: Uint8Array }

/**
 * "LAY FLAT": one model turned onto its largest flat face, from the plain editor's Transform panel. One job: run the
 * engine's flat-base graph in the analysis worker and turn the model by its answer - and, before the turn, SHOW the face
 * it will put down (round 33, A: Fable BUILD over Codex LEAVE).
 *
 * It hands back the turn, the preview's start and end, and the face to tint, from four things handed in.
 *
 * ONE ANSWER PER MESH, SHARED: the face does not depend on how the model is turned (the engine reads the model's own
 * frame), so the hover's answer is the click's, and a click while the hover's job still runs waits for that job rather
 * than starting a second one. A replaced or cancelled job is forgotten, so the next ask runs it again.
 *
 * THE TURN IS AN ORDINARY ROTATION, so it is one Undo like a turn of the rotate gizmo, and it does to supports exactly
 * what that does (`transform/set`). The answer is applied to the unit AS IT IS WHEN THE ANSWER ARRIVES, read from the
 * scene ref - a model moved or removed while the engine worked must not be turned from a stale copy.
 *
 * A REFUSAL IS SAID, never swallowed: no flat area large enough, or the largest one is the floor of a cup. The model is
 * left as it was and the line says to turn it by hand - the trap both reviewers named (round 23).
 */
export function useLayFlat(host: {
  analysis: () => AnalysisClient;
  sceneRef: MutableRefObject<PrintScene>;
  dispatch: (command: SceneCommand) => void;
  setStatusMessage: (message: Message) => void;
}): { layFlat: (unitId: string) => Promise<boolean>; preview: (unitId: string) => void; endPreview: () => void; previewed: LayFlatPreview | undefined } {
  const { analysis, sceneRef, dispatch, setStatusMessage } = host;
  const answers = useRef(new WeakMap<TriangleMesh, Promise<FlatBase | undefined>>());
  const wanted = useRef<string>();
  const [previewed, setPreviewed] = useState<LayFlatPreview>();

  /** The engine's answer for this mesh: the one already asked for, or a new job. A job that gave nothing is not kept. */
  const answerFor = useCallback((unitId: string, mesh: TriangleMesh, name: string): Promise<FlatBase | undefined> => {
    const known = answers.current.get(mesh);
    if (known) return known;
    const asked = analysis().flatBase(`flat-base:${unitId}`, mesh, { key: 'Laying {name} flat', vars: { name } })
      .then((base) => { if (!base) answers.current.delete(mesh); return base; },
        (error: unknown) => { answers.current.delete(mesh); throw error; });
    answers.current.set(mesh, asked);
    return asked;
  }, [analysis]);

  const preview = useCallback((unitId: string) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    wanted.current = unitId;
    if (!unit) return;
    const source = unit.source;
    answerFor(unitId, source, unit.name).then((base) => {
      // Only if the pointer is still on the key for THIS model, and the model still has that mesh.
      const now = sceneRef.current.units.find((candidate) => candidate.id === unitId);
      if (wanted.current !== unitId || now?.source !== source || base?.kind !== 'flat') return;
      const mask = new Uint8Array(source.indices.length / 3);
      for (const face of base.faces) mask[face] = 1;
      setPreviewed({ unitId, mask });
    }, () => {});
  }, [answerFor, sceneRef]);

  const endPreview = useCallback(() => {
    wanted.current = undefined;
    setPreviewed(undefined);
  }, []);

  const layFlat = useCallback((unitId: string): Promise<boolean> => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (!unit) return Promise.resolve(false);
    const name = unit.name;
    setStatusMessage({ key: 'Looking for the largest flat face of {name}…', vars: { name } });
    return answerFor(unitId, unit.source, name).then((base) => {
      const now = sceneRef.current.units.find((candidate) => candidate.id === unitId);
      if (!now) return false;
      if (!base) { setStatusMessage({ key: 'Lay flat could not run on {name}. The model is unchanged.', vars: { name } }); return false; }
      if (base.kind === 'refused') {
        setStatusMessage({ key: 'No flat face of {name} can stand on the plate. The model is unchanged; turn it by hand.', vars: { name } });
        return false;
      }
      // An "Any model" card records that it was laid flat, in the SAME step as the turn: one Undo takes back both.
      dispatch({ type: 'batch', commands: [
        { type: 'transform/set', unitId, transform: { ...now.transform, rotation: rotationFromPose(base) } },
        ...(now.anyModel ? [{ type: 'unit/anyModel' as const, unitId, anyModel: 'flat' as const }] : []),
      ] });
      setStatusMessage({ key: 'Laid {name} on its largest flat face ({area} mm²). Undo puts it back.', vars: { name, area: Math.round(base.areaMm2) } });
      return true;
    }).catch(() => {
      // A cancel from the background-work list, or a worker error, REJECTS: unanswered, it left "Looking for the largest
      // flat face…" on the line for good and an unhandled rejection (review 2026-12-01). The model was never turned.
      setStatusMessage({ key: 'Lay flat could not run on {name}. The model is unchanged.', vars: { name } });
      return false;
    });
  }, [answerFor, dispatch, sceneRef, setStatusMessage]);

  return { layFlat, preview, endPreview, previewed };
}
