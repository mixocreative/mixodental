import { useCallback } from 'react';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import type { DentalAllowStamp } from '@mixo-geocore/host/dental/dentalPolicy';
import type { Message } from '../../i18n';
import type { PrintScene, SceneCommand } from '../../state/project';

/*
 * STEP 2 - SUPPORT AREA: what its tools DO. One paint or erase stroke on the model, and the four tool keys. Moved out of
 * `App.tsx` on 2026-11-30 (per-step folders, docs/STEPS.md), so Step 2's behaviour is in Step 2's folder beside its
 * dock (`DentalAreaStep.tsx`), as Edit rim's is in `dental/rim/useRimDrawing.ts`. It is handed nothing App did not
 * already use for these: the live session and scene, dispatch, send and the status line.
 */
export function useAreaPainting({ session, scene, dispatch, send, setStatus }: {
  /** Live refs, not state: a stroke ending must read what is true NOW, not what it closed over. */
  session: { readonly current: EditSession };
  scene: { readonly current: PrintScene };
  dispatch: (command: SceneCommand, edit?: string) => void;
  send: (event: SessionEvent) => void;
  setStatus: (key: string, vars?: Message['vars'], other?: string) => void;
}) {
  /** One Dental surface stroke is one undo step and never shares no-support-zone commands. */
  const onDentalStroke = useCallback((unitId: string, stamps: DentalAllowStamp[]) => {
    if (session.current.mode !== 'dental' || session.current.dentalStage !== 'area' || unitId !== scene.current.activeUnitId || stamps.length === 0) return;
    dispatch({ type: 'dental/stamps/add', unitId, stamps });
    setStatus(stamps[stamps.length - 1]!.kind === 'allow' ? 'Dental support area painted.' : 'Dental support area erased.');
  }, [dispatch, scene, session, setStatus]);

  /** The tool keys: picking one only ever picks it (see `setDentalTool` in `dental/editingMode.ts`). */
  const onAreaCommand = useCallback((id: AreaCommandId) => {
    send({ type: 'setDentalTool', tool: AREA_TOOL_OF[id] });
  }, [send]);

  return { onDentalStroke, onAreaCommand };
}

const AREA_TOOL_OF = {
  'dental.tool.paint': 'paint', 'dental.tool.erase': 'erase', 'dental.tool.add': 'add', 'dental.tool.select': 'select',
} as const;

/** The keys of Step 2's tool switch that this hook presses (`onAreaCommand`). */
export type AreaCommandId = keyof typeof AREA_TOOL_OF;
