import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { importRefusal } from '@mixo-geocore/editing/status';
import { openProjectFile } from './openProject';
import { saveFailure, savedStatus, SAVE_CANCELLED } from '@mixo-geocore/editing/project';
import type { EditMode, StatusMessage } from '@mixo-geocore/editing/types';
import type { UndoAction } from '@mixo-geocore/editing/toast';
import type { PrintScene } from '../state/project';
import { packProject, projectFileName, PROJECT_EXTENSION, sameUnits } from '../state/projectFile';
import { t } from '../i18n';
import { jobActivity } from '@mixo-geocore/host/workers/jobActivity';
import { createProjectWorker } from '../workers/factories';
import { ProjectClient } from '../workers/projectClient';
import { isAbort, RUNTIME } from './appShared';

/** The browser's save dialog, where it has one; automation cannot answer a native dialog, so it downloads instead. */
type SavePicker = (options: object) => Promise<{ name: string; createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>;
const savePicker = (): SavePicker | undefined => (typeof window !== 'undefined' && !navigator.webdriver ? (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker : undefined);

/**
 * Save project and Open project: the scene as a `.mixodental` file and back. Opening replaces the
 * plate as one history step (an Undo toast when objects were there); it waits while a mode is on,
 * like an import. `dirty` is true once the objects differ from the last save or open, which arms the
 * page's leave prompt.
 */
export function useProjectFile(host: {
  sceneRef: MutableRefObject<PrintScene>;
  modeRef: MutableRefObject<{ mode: EditMode }>;
  replace: (scene: PrintScene) => void;
  setStatusMessage: (message: StatusMessage) => void;
  offerUndo: (action: UndoAction) => void;
  refused: (message: StatusMessage) => void;
  /** The scene the history shows now (it moves with every step, so the leave prompt follows it). */
  scene: PrintScene;
  /** The file replaced the plate. */
  onOpened?: () => void;
}) {
  const { sceneRef, modeRef, replace, setStatusMessage, offerUndo, refused, scene, onOpened } = host;
  const saved = useRef<PrintScene>(scene);
  const busy = useRef(false);
  const projectClient = useRef<ProjectClient>();
  const client = () => (projectClient.current ??= new ProjectClient(createProjectWorker));
  const dirty = !sameUnits(scene, saved.current);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const openProject = useCallback(async (file: File, modelsIgnored = false) => {
    const refusal = importRefusal(modeRef.current.mode);
    if (refusal) return refused(refusal);
    if (busy.current) return;
    busy.current = true;
    try {
      const opened = await openProjectFile(file, {
        runtime: RUNTIME, read: (blob, limit) => client().open(blob, limit), mode: () => modeRef.current.mode,
        hadObjects: () => sceneRef.current.units.length > 0, replace, markSaved: (opened) => { saved.current = opened; },
        setStatusMessage, offerUndo, refused,
      }, modelsIgnored);
      if (opened) onOpened?.();
    } finally {
      busy.current = false;
    }
  }, [modeRef, offerUndo, onOpened, refused, replace, sceneRef, setStatusMessage]);

  const saveProject = useCallback(async () => {
    const current = sceneRef.current;
    if (current.units.length === 0) return;
    // A press during an open is refused OUT LOUD (cia MD-03): a silent return looked exactly like a Save that worked.
    if (busy.current) return setStatusMessage({ key: 'Wait for the open to finish, then save.' });
    busy.current = true;
    let name = projectFileName(current);
    const job = jobActivity.begin({ label: { key: 'Saving {name}', vars: { name } }, context: 'project' });
    try {
      // The dialog first: it needs the click's activation, which a long pack could outlast.
      const picker = savePicker();
      const target = await picker?.({ suggestedName: name, types: [{ description: t('mixoDental project'), accept: { 'application/octet-stream': [PROJECT_EXTENSION] } }] });
      const file = await packProject(current);
      job.progress({ fraction: 0.8 });
      if (target) {
        const writable = await target.createWritable();
        await writable.write(file);
        await writable.close();
        name = target.name;
      } else {
        const url = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      const outcome = saveOutcome(Boolean(target), name);
      if (outcome.markSaved) saved.current = current;
      setStatusMessage(outcome.status);
      job.end();
    } catch (error) {
      job.end();
      setStatusMessage(isAbort(error) ? SAVE_CANCELLED : saveFailure(error, name));
    } finally {
      busy.current = false;
    }
  }, [sceneRef, setStatusMessage]);

  /** The file chooser for Open project: a detached input, so the page keeps one file input (Import models). */
  const chooseProject = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PROJECT_EXTENSION;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) void openProject(file);
    });
    input.click();
  }, [openProject]);

  /** The file as the last Save project (or Open) holds it, for the deck's per-file "Not saved" chip (Fable, P5b). */
  const savedUnit = useCallback((unitId: string) => saved.current.units.find((unit) => unit.id === unitId), []);
  return { openProject, saveProject, chooseProject, savedUnit };
}

/**
 * What a finished save may claim. Only a write through the save dialog is CONFIRMED: the fallback for browsers
 * without one (Firefox, Safari) is a plain download, which the page cannot see land - the person may cancel it, or
 * the browser may block it. So that path does not mark the project saved, which keeps the leave-page warning on,
 * and the status line says where the file went instead of "Saved" (cia audit MD-01, 2026-11-21: the old line
 * turned the warning off on a download that may never have happened, and a closed tab lost the case).
 */
export function saveOutcome(confirmed: boolean, name: string): { markSaved: boolean; status: StatusMessage } {
  return confirmed
    ? { markSaved: true, status: savedStatus(name) }
    : { markSaved: false, status: { key: "Sent {name} to your browser's downloads. Check that it arrived before you close the page.", vars: { name } } };
}
