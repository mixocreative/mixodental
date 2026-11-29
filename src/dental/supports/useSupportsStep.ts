import { useCallback } from 'react';
import type { EditSession, SessionEvent } from '@mixo-geocore/editing/session';
import { dentalLabelOf } from '@mixo-geocore/host/dental/label';
import type { ExportKind } from '@mixo-geocore/host/supports/export';
import { resolveSettings } from '@mixo-geocore/host/supports/unitSupports';
import type { Message } from '../../i18n';
import type { PrintScene, SceneCommand, SupportSettings } from '../../state/project';

/*
 * STEP 3 - SUPPORTS: what its closing keys DO - OK (finish this aligner), Add another, and Export STL. Moved out of
 * `App.tsx`'s `runCommand` switch on 2026-11-30 (per-step folders, docs/STEPS.md), so Step 3's way out is in Step 3's
 * folder beside its dock (`DentalSupportsStep.tsx`). Handed only what App already used for these three; Back stays in
 * App, because going back reaches every step's state (it fails the repo's rule 1 - docs/size-debt.md).
 */
export function useSupportsStep({ session, scene, dispatch, send, setStatus, requestView, setDoneHint, runExport }: {
  /** Live refs, not state: a key press must read what is true NOW. */
  session: { readonly current: EditSession };
  scene: { readonly current: PrintScene };
  dispatch: (command: SceneCommand, edit?: string) => void;
  send: (event: SessionEvent) => void;
  setStatus: (key: string, vars?: Message['vars'], other?: string) => void;
  /** Frame the plate again once the aligner is done with. */
  requestView: (kind: 'fit') => void;
  /** The deck's "{n} finished" hint after OK. */
  setDoneHint: (count: number) => void;
  runExport: (kind: ExportKind) => Promise<unknown>;
}) {
  const onSupportsCommand = useCallback((id: SupportsCommandId) => {
    const { dentalUnitId, dentalFinished, dentalStage } = session.current;
    const unit = scene.current.units.find((candidate) => candidate.id === dentalUnitId);
    if (!unit || dentalStage !== 'review' || !unit.supports) return;
    if (id === 'dental.export') {
      send({ type: 'exportedDental', unitId: unit.id });
      return void runExport('active-printable');
    }
    const label = dentalLabelOf(resolveSettings(unit.settings).labelText);
    /*
     * FINISHING ONE MODEL NO LONGER MOVES THE OTHERS (owner's ruling, 2026-11-18). It used to
     * re-lay every finished unit plus this one - and `arrangeCommands` MOVES each unit it is
     * given, which drops that unit's build. So on a case of twenty-four, finishing the seventh
     * re-arranged and invalidated the six before it. Completing one model is not a reason to
     * disturb another; arranging is a press of its own, and the deck now carries it.
     */
    const commands: SceneCommand[] = resolveSettings(unit.settings).labelText === label ? []
      : [{ type: 'settings/set' as const, unitId: unit.id, settings: { ...resolveSettings(unit.settings), labelText: label } as SupportSettings }];
    if (commands.length > 0) dispatch({ type: 'batch', commands });
    const count = new Set([...dentalFinished, unit.id]).size;
    if (id === 'dental.addAnother') {
      send({ type: 'addAnotherDental', unitId: unit.id });
      requestView('fit');
      return setStatus('{name} finished. Add the next aligner of the same type.', { name: unit.name });
    }
    send({ type: 'finishDental', unitId: unit.id });
    requestView('fit');
    setDoneHint(count);
    return setStatus('Finished {n} aligner on the plate. Export STL or Save project to keep it.', { n: count }, 'Finished {n} aligners on the plate. Export STL or Save project to keep them.');
  }, [dispatch, requestView, runExport, scene, send, session, setDoneHint, setStatus]);

  return { onSupportsCommand };
}

/** The keys of Step 3 that this hook presses (`onSupportsCommand`). */
export type SupportsCommandId = 'dental.finish' | 'dental.addAnother' | 'dental.export';
