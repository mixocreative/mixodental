// Copyright (c) Mixo Creative.

import { useCallback, type MutableRefObject } from 'react';
import type { Message } from '../i18n';
import type { PrintScene, SceneCommand } from '../state/project';
import type { AnalysisClient } from '../workers/analysisClient';
import { rotationFromPose } from './layFlat';

/**
 * "LAY FLAT": one model turned onto its largest flat face, from the plain editor's Transform panel. One job: run the
 * engine's flat-base graph in the analysis worker and turn the model by its answer.
 *
 * It hands back ONE function from four things handed in, which is why it is a module and not lines in `App.tsx`.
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
}): (unitId: string) => void {
  const { analysis, sceneRef, dispatch, setStatusMessage } = host;
  return useCallback((unitId: string) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (!unit) return;
    const name = unit.name;
    setStatusMessage({ key: 'Looking for the largest flat face of {name}…', vars: { name } });
    void analysis().flatBase(`flat-base:${unitId}`, unit.source, { key: 'Laying {name} flat', vars: { name } }).then((base) => {
      const now = sceneRef.current.units.find((candidate) => candidate.id === unitId);
      if (!now) return;
      if (!base) return setStatusMessage({ key: 'Lay flat could not run on {name}. The model is unchanged.', vars: { name } });
      if (base.kind === 'refused') {
        return setStatusMessage({ key: 'No flat face of {name} can stand on the plate. The model is unchanged; turn it by hand.', vars: { name } });
      }
      dispatch({ type: 'transform/set', unitId, transform: { ...now.transform, rotation: rotationFromPose(base) } });
      setStatusMessage({ key: 'Laid {name} on its largest flat face ({area} mm²). Undo puts it back.', vars: { name, area: Math.round(base.areaMm2) } });
    });
  }, [analysis, dispatch, sceneRef, setStatusMessage]);
}
