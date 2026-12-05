/*
 * The app shell: the screens, the modes, and the wiring between the scene, the workers and the
 * viewport.
 *
 * DEBT, NAMED 2026-11-12: 1611 lines, over this project's ~1000-line line where the cut is taken
 * rather than named. It is named here anyway because the obvious cut is the wrong one, and writing
 * that down is worth more than a line count.
 *
 * NOT the cut: lifting the `ui: UiState` literal into a `buildUiState(...)`. `UiState` has about
 * fifty fields and they are derived from the scene, the session, the denture state, the history and
 * half a dozen flags - so a builder would need nearly as much handed in as it hands back. That is a
 * HUB, not a job, and this repo's test is that a module is clean when its output is NARROWER than
 * its input. It is the same reason `built` and `failedBuilds` stayed here while `buildViews` and
 * `useSupportBuilds` were extracted.
 *
 * THE CUT: the dental facts inside that literal - `dentalRimAnchors`, `dentalRimClosed`,
 * `dentalRimProblem`, `dentalAlignerReady`, `dentalTiltBusy`, `dentalProposed`, `dentalKind`,
 * `dentureResolvable`, `dentalStage` and the rest. Three structures in (the active unit, the
 * session, the denture state), a handful of scalars out: narrower out than in, pure, and testable
 * with no framework. Take it after the engine-65 work lands (sections 3c/3d of
 * docs/design.md#2026-11-12-three-repo-refactor-plan) - cutting the shell while the engine moves
 * underneath it produces a diff nobody can review.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Progress } from './progress/Progress';
import { PRODUCT_NAMING } from './productNaming';
import { useSlowJob } from './ui/useSlowJob';
import { angleEvidence } from './dental/angleEvidence';
import { SceneLegend, legendRows } from './components/SceneLegend';
import { labelForIndex } from '@mixo-geocore/host/core/analysis/mesh';
import type { PlacementResult } from '@mixo-geocore/host/core/analysis/types';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import JobActivityPanel from './components/JobActivity';
import { stagedJobBar } from './denture/progress/StagedProgress';
import { AnalysisClient } from './workers/analysisClient';
import { ImportClient } from './workers/importClient';
import { createAnalysisWorker, createImportWorker, createMeshWorker } from './workers/factories';
import { SupportMeshClient } from '@mixo-geocore/host/workers/meshClient';
import ObjectViewport from './components/ObjectViewport';
import BabylonObjectViewport from './components/BabylonObjectViewport';
import { readRenderer } from './ui/renderer';
import { ConfirmModal } from './components/ConfirmModal';
import { Icon } from './ui/Icon';
import DebugSection from './components/DebugSection';
import { useDebugLayers, visibleLayers } from './components/useDebugLayers';
import { CirclePreview } from './components/viewport/CirclePreview';
import type { GizmoMode, ViewRequest } from './components/viewport/types';
import SettingsPanel from './components/SettingsPanel';
import { ShapeBand } from './components/ShapeBand';
import { BrandLogo } from './components/BrandLogo';
import { EditBar } from './components/EditBar';
import { DentalBar } from './components/DentalBar';
import { CommandButton } from './components/CommandButton';
import { ModeSections } from './components/ModeEntry';
import { ObjectList } from './components/ObjectList';
import { PlatePanel } from './components/PlatePanel';
import { usePlateArrange } from './components/usePlateArrange';
import { ProblemList } from './components/ProblemList';
import { ZonesBar } from './components/ZonesBar';
import { Segmented } from './components/Segmented';
import { RUNTIME, triangleCount } from './components/appShared';
import { useSupportChecks } from './components/useSupportChecks';
import { useExport } from './components/useExport';
import { useImportFiles } from './components/useImportFiles';
import { useRegenerate } from './components/useRegenerate';
import { currentDentalPreview, shownDentalPreview, useDentalPreview } from './components/useDentalPreview';
import { useDentalTuning } from './components/useDentalTuning';
import { useAreaRisks } from './components/useAreaRisks';
import { useDentalFlow } from './components/useDentalFlow';
import { useDentureJob } from './denture/useDentureJob';
import { isDentureJob, jobKindOf, wordKindOf } from './denture/jobKind';
import { toggledFlip } from './denture/state/caseFlip';
import { typeHasSides } from './dentalTypes/typeGraphs';
import { kindMessage, kindText, type WordKind } from './denture/kindText';
import type { DentalKind } from '@mixo-geocore/host/dental/dentalKind';
import { fileStepText } from './denture/steps/start/startText';
import { LiveTipSummary } from './denture/steps/orient/LiveTipSummary';
import { useAutoCheck } from './denture/steps/supports/useAutoCheck';
import { dentureAddOnTint } from './denture/parts/addOnTint';
import { PartsList } from './denture/parts/PartsList';
import { placementParts } from './denture/parts/partRoles';
import type { UnresolvedPoint } from '@mixo-geocore/host/core/supports/mesh';
import { useFreeTransform } from './components/useFreeTransform';
import type { DentalFreeControls } from './components/OrientationBar';
import { useProjectFile } from './components/useProjectFile';
import { publishSceneSave } from './rescue';
import { PanelBoundary } from './components/PanelBoundary';
import { isProjectFile } from './state/projectFile';
import { hint } from './components/hint';
import { isOrientationStep, NO_SUPPORT_MESHES, shownProblems } from './dental/step1View';
import { LanguageSelect } from './components/LanguageSelect';
import { canUndo as historyCanUndo, createSceneHistory, historyReducer, sameData } from './state/history';
import { meshTier, refusalLimit } from '@mixo-geocore/host/core/budget';
import { TriangleGate } from '@mixo-geocore/host/core/jobGate';
import { emptyScene, reduceScene, type ContactSettings, type PrintScene, type PrintUnit, type SceneCommand, type SupportSettings } from './state/project';
import { reorients } from './state/rotation';
import type { ModelTransform } from '@mixo-geocore/host/state/transform';
import { useRimDrawing } from './dental/rim/useRimDrawing';
import { useSupportEdits } from './supports/useSupportEdits';
import { notBuiltByHand } from '@mixo-geocore/editing/addOutcome';
import { settleHeldEdits, type HeldEdit } from './supports/heldEdits';
import { pathProblems } from './core/surfacePath/validate';
import type { ExportKind } from '@mixo-geocore/host/supports/export';
import type { SupportContact } from '@mixo-geocore/host/core/supports/mesh';
import { type ZoneStamp } from '@mixo-geocore/host/core/supports/zones';
import type { DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import { useAreaPainting } from './dental/area/useAreaPainting';
import { deleteCommands } from './supports/selection';
import { canvasGesture, gesture, type GestureKind } from '@mixo-geocore/editing/gesture';
import { TIPS_START, tipsButton, tipsCamera, tipsPress } from '@mixo-geocore/editing/view';
import { applyPreset, setRoofMode, updateSetting, withShape, type LiveSupportSettings, type SettingKey, type ShapeKey } from '@mixo-geocore/host/core/supports/settings';
import { contactsWith, currentBuild, hiddenByZones, liftCommands, placementPending, PLACEMENT_KEYS, resolveSettings, unitContacts, unitRemovedCount, withRekeyedHandWork, type UnitBuild } from '@mixo-geocore/host/supports/unitSupports';
import { COMMAND_IDS, resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import { effectiveBrushMode } from '@mixo-geocore/editing/selection';
import { keyAction } from '@mixo-geocore/editing/keys';
import { customisedAmong, liveSelection, scopeCounts, shapePatch, shapeView } from '@mixo-geocore/editing/shapeEdit';
import { lockNote, sectionLocked, type Panel } from '@mixo-geocore/editing/locks';
import { editsSupports, initialSession, reduceSession, selectsTips, startsEditing, type SessionEvent } from '@mixo-geocore/editing/session';
import { acceptsDentalDrop, isRimStep, rimStepKeeps } from './dental/dentalPredicates';
import type { DentalNotice } from './dental/dentalSession';
import { StartScreen, type ChooserScreen, type StartScreenId } from './components/StartScreen';
import { seedRimDraft } from './dental/rim/seedFromDetected';
import { compareDetectedRim, rimCheckText } from './dental/rim/detectAgain';
import { ItemsPage } from './items/ItemsPage';
import { useThumbnails } from './items/useThumbnails';
import { useBatchDetect } from './items/useBatchDetect';
import { useAutoGen } from './autoGen/useAutoGen';
import { useRecipes } from './recipes/useRecipes';
import { isTypeDefault } from './recipes/supportRecipe';
import { deckUsage } from './items/deckBudget';
import { holdsTypedWork, profileToOpen, purposeOfUnit, purposesOf } from './items/rowPurpose';
import { stageDoor, type DoorPress } from './items/stageDoor';
import { useLayFlat } from './anyModel/useLayFlat';
import { ANY_MODEL } from './components/purposes';
import { tokenCss } from './ui/tokenColour';
import type { Stage } from './items/stageMarks';
import type { ToolId } from './state/tools';
import type { ImportRefusal } from './items/rowState';
import { hasGeometry, type HeldBuild } from './plate/releasedBuild';
import { useSupportBuilds } from './components/useSupportBuilds';
import { isBuilding, meshesOf, rimGap, withGeometry } from './plate/buildViews';
import { appDefaultProfile } from './dentalTypes/appDefaults';
import { measuredDockInset, stepPanelInset } from './dental/stepPanelInset';
import { backCommands, backEntersOrient, backLosesWork, backNeedsConfirm, exitCommands, keptDentalWork, exitNeedsConfirm, keepsManualArea, manualEditCounts, opensAtArea, opensAtSupports, startsDentalStep } from './dental/flow';
import { alignerSettings, applyRecipeCommands, matchesApplied, recipeStructure, reviewStructureOf } from './dental/stages';
import { dentalLabelCommands } from './dental/stages';
import type { DentalReview } from './dental/supports/DentalSupportsStep';
import { useSupportsStep } from './dental/supports/useSupportsStep';
import { BUILDING_STATUS, busyStatus, sessionStatus } from '@mixo-geocore/editing/status';
import { CodedError, errorStatus } from '@mixo-geocore/editing/errors';
import { stepKind } from './state/stepKind';
import { toastAlive, UNDO_TOAST_MS, undoToast, type UndoAction, type UndoToast as UndoToastState } from '@mixo-geocore/editing/toast';
import UndoToast from './components/UndoToast';
import TermsDialog from './components/TermsDialog';
import { onBench } from './bench/benchScene';
import type { BrushMode } from '@mixo-geocore/editing/types';
import { detectLanguage, plural, setLanguage, t, translateMessage, type Lang, type Message } from './i18n';

const NO_OVERRIDES: ContactSettings = {};
const NO_CONTACTS: readonly SupportContact[] = [];

/** Settings edits come in bursts (typing a value); a unit's preview rebuild waits this long. */
/** The footer line of each start screen (i18n keys). */
const START_HINT: Record<Exclude<StartScreenId, 'file'>, string> = { drop: 'Drop one or more files, or choose what to make.', items: 'Work through the files one at a time.' };

/** The Export STL commands (editing/commands): `export.` and the kind. */
const EXPORT_IDS = COMMAND_IDS.filter((id): id is Extract<CommandId, `export.${string}`> => id.startsWith('export.'));
const exportKindOf = (id: CommandId) => id.slice('export.'.length) as ExportKind;

/** The viewport's mode chrome classes per gesture. */
const VIEWPORT_CLASS: Record<GestureKind, string> = {
  none: '',
  zones: ' viewport--editing viewport--zones',
  'dental-aligner': ' viewport--editing viewport--dental',
  'dental-rim': ' viewport--editing viewport--dental',
  'dental-area': ' viewport--editing viewport--dental',
  'dental-review': ' viewport--editing viewport--dental',
  add: ' viewport--editing',
  pick: ' viewport--editing',
  drag: ' viewport--editing',
};

/** Heavy-job admission for the whole app: placements, preview builds and exports share it. */
const HEAVY_JOBS = new TriangleGate(refusalLimit(RUNTIME));
/** A stable empty list, so the batch hook's effect does not re-run on every render. */
const NO_UNITS: readonly PrintUnit[] = [];

/*
 * Which renderer draws the 3D view, read ONCE at module load (src/ui/renderer.ts): three.js, or
 * Babylon with `?renderer=babylon`. Read once on purpose -- swapping renderers mid-session would
 * tear down a live scene and the engine session's meshes with it, so the choice changes on reload
 * and only on reload. Both components take `ObjectViewportProps`, so this is the whole switch.
 */
const Viewport = readRenderer() === 'babylon' ? BabylonObjectViewport : ObjectViewport;

export default function App() {
  const [history, dispatchHistory] = useReducer(historyReducer, emptyScene, createSceneHistory);
  const scene = history.present;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  /** `edit`: commands of one edit that share one undo step (a number field's typing). */
  const dispatch = useCallback((command: SceneCommand, edit?: string) => dispatchHistory({ type: 'command', command, ...(edit ? { edit } : {}) }), []);

  const cancelEdit = useCallback((edit: string) => dispatchHistory({ type: 'cancelEdit', edit }), []);

  const [lang, setLang] = useState<Lang>(detectLanguage);
  const [termsOpen, setTermsOpen] = useState(false);
  setLanguage(lang);
  const chooseLanguage = (next: Lang) => {
    setLanguage(next, true);
    setLang(next);
  };
  const [status, setStatusMessage] = useState<Message>({ key: START_HINT.drop });
  const setStatus = useCallback((key: string, vars?: Message['vars'], other?: string) => setStatusMessage({ key, ...(vars ? { vars } : {}), ...(other ? { other } : {}) }), []);
  // Support Edit Mode / zones mode, tools and selection (src/editing/session): view state of the
  // active object, never in history. `send` steps it and says what changed on the status line.
  const [session, setSession] = useState(initialSession);
  /** The full-screen start in front of the workspace (docs/ROADMAP.md ST); null: the editor. */
  const [startScreen, setStartScreen] = useState<StartScreenId | null>('drop');
  /** Files of the last drop that never became units: rows on the Items page, not a lost status line. */
  const [refusedFiles, setRefusedFiles] = useState<readonly { name: string; refusal: ImportRefusal }[]>([]);
  /** The purpose pressed for a multi-file drop: what the batch detects against (plan §0b step 2). */
  /**
   * WHAT EACH FILE IS (`unitId` -> dental profile), and it is per FILE rather than per case.
   *
   * It was one answer for the whole drop until the owner saw it: *"each file has a category and
   * type, but it ask me what i am making for all files, which is wrong."* (2026-11-18). A category
   * and a type are attributes OF A MODEL - an upper aligner, a lower aligner, a denture base can
   * arrive in one drop - so the answer belongs on the row, not on a question that gates the screen.
   * `Set all` on the deck is the convenience that keeps a 24-file stage case to one press; it is an
   * action applied to the rows, not a question about the case.
   *
   * A unit with no entry has not been answered, and nothing is detected for it: `dentalOrient` takes
   * the profile as an argument, so there is nothing to run until its own answer exists.
   */
  const [unitPurposes, setUnitPurposes] = useState<ReadonlyMap<string, string>>(new Map());
  /** The next dental import replaces the plate (a file chosen on the start screens). */
  const importRef = useRef<(files: readonly File[]) => Promise<void>>();
  const sessionRef = useRef(session);
  const { mode: editMode, selection } = session;
  const press = gesture(session);
  /** Support Edit Mode, or dental Step 3 which reuses its tools. */
  const editing = editsSupports(session);
  /** The tool as it is now, for canvas clicks (the canvas renders a step behind the DOM). */
  const liveTool = useCallback(() => sessionRef.current, []);
  // Like Blender's Support Edit Mode, undo inside the mode stops at the scene it was entered with.
  const historyRef = useRef(history);
  historyRef.current = history;
  /** The scene the mode was entered with (a snapshot, so it survives the history cap). */
  const undoFloor = useRef<PrintScene | undefined>(undefined);
  /** A dental step began and its floor waits for the render that holds the step's opening commands (src/dental/flow.ts). */
  const stepFloorDue = useRef(false);
  /** Renders Undo again once a step's floor is set (the floor is a ref). */
  const [, setFloorSet] = useState(0);
  const send = useCallback((event: SessionEvent) => {
    const previous = sessionRef.current;
    const next = reduceSession(previous, event);
    if (next === previous) {
      const refusal = sessionStatus(previous, next, event);
      if (refusal) setStatusMessage(refusal);
      return;
    }
    if (startsEditing(previous, next)) undoFloor.current = historyRef.current.present;
    // A dental step began: its floor is the scene once this event's commands have landed (the effect below).
    // NOT inside one Edit: its floor is the file as it was opened, and a detour (Edit rim, the support area) must not
    // move it, or Discard changes and Undo would stop short of what the operator opened (Fable's round-1 finding).
    if (startsDentalStep(previous, next) && !(previous.dentalEditing && next.dentalEditing)) stepFloorDue.current = true;
    sessionRef.current = next;
    setSession(next);
    // A new dental step starts clean: the last step's undo toast and notices do not follow.
    if (next.mode === 'dental' && (next.dentalStage !== previous.dentalStage || next.dentalAligner !== previous.dentalAligner)) { setToast(undefined); setBackAsk(false); }
    if (event.type === 'startDental') {
      setDoneHint(undefined);
      if (event.file) void importRef.current?.([event.file]);
    }
    const message = sessionStatus(previous, next, event);
    if (message) setStatusMessage(message);
  }, []);
  useEffect(() => {
    if (!stepFloorDue.current) return;
    stepFloorDue.current = false;
    undoFloor.current = history.present;
    setFloorSet((count) => count + 1);
  }, [history, session]);
  const canUndo = historyCanUndo(history, editMode === 'off' ? undefined : undoFloor.current);
  const undoStep = canUndo ? stepKind(history.past.at(-1), history.present) : undefined;
  const redoStep = stepKind(history.present, history.future[0]);
  /** Steps back unless the mode's floor stops it; false when nothing was undone. */
  const undo = useCallback((): boolean => {
    if (!historyCanUndo(historyRef.current, sessionRef.current.mode === 'off' ? undefined : undoFloor.current)) return false;
    dispatchHistory({ type: 'undo' });
    return true;
  }, []);
  /** Restore step: the step is changed from the way it began (its floor), so there is something to put back. */
  const stepRestorable = session.mode === 'dental' && undoFloor.current !== undefined && !sameData(history.present, undoFloor.current);
  /** Returns the current dental step to the exact scene it began with, as one undo step. */
  const restoreStep = useCallback(() => {
    const floor = undoFloor.current;
    if (sessionRef.current.mode !== 'dental' || !floor) return;
    dispatchHistory({ type: 'restore', scene: floor });
    setStatus('Step restored. Undo brings your changes back.');
  }, [setStatus]);
  // Destructive actions run at once and offer Undo on a toast (editing/toast) instead of asking first.
  const [toast, setToast] = useState<UndoToastState>();
  /** Back from Step 3 is waiting for the answer: it would discard hand work. */
  const [backAsk, setBackAsk] = useState(false);
  /**
   * Exit is waiting for the answer: it would discard supports, hand edits or paint.
   *
   * A MODAL, WHERE BACK'S QUESTION IS A BLOCK IN ITS PANEL, and the difference is not taste. Back
   * belongs to Step 3 and asks inside Step 3's own dock, where the operator is already looking. This
   * control sits in the HEADER at every step, including rim define mode, which has no dock of its
   * own to put a question in - so the question has to carry its own surface.
   */
  /** Discard changes (Edit) is waiting for the answer: the file's changes since it was opened would go. */
  const [discardAsk, setDiscardAsk] = useState(false);
  // Back out of Rim, Step 1, would throw the operator's own drawing away: asked first (round 39).
  const [rimBackAsk, setRimBackAsk] = useState(false);
  /** What the way out of a dental screen said happened to the work, for the deck to show first (`leaveFor`). */
  const leftStatus = useRef<Message | undefined>(undefined);
  /**
   * The file as it was when a detour of Edit began (Edit support area, Edit rim): the detour's Cancel restores it, and
   * its Done rebuilds only when the scene moved away from it. A snapshot, like the undo floor, so the history cap
   * cannot outrun it.
   */
  const detourStart = useRef<PrintScene | undefined>(undefined);
  /** Change print angle (Edit) is waiting for the answer: it removes the supports. */
  const [angleAsk, setAngleAsk] = useState(false);
  /** The deck's Remove, on a file with dental work: which of the two it means is asked (Fable, P5a, 2026-11-29). */
  const [removeAsk, setRemoveAsk] = useState<PrintUnit | undefined>(undefined);
  /** After OK: how many aligners were finished, until the hint is dismissed. */
  const [doneHint, setDoneHint] = useState<number>();
  const toastSeq = useRef(0);
  const offerUndo = useCallback((action: UndoAction) => setToast(undoToast(++toastSeq.current, action)), []);
  const closeToast = useCallback(() => setToast(undefined), []);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [focus, setFocus] = useState<{ point: [number, number, number]; area: number; seq: number }>();
  /** The support just added (its object, tip and a counter): the viewport flashes a ring there. */
  const [added, setAdded] = useState<{ unitId: string; point: Vector; normal: Vector; seq: number; pending?: boolean; contactId?: string }>();
  /*
   * THE RING BELONGS TO THE VISIT IT WAS MADE IN (UX sweep C3/A8). `AddFlash` starts its flash when it MOUNTS, and the
   * viewport remounts on the way back in, so a ring left here replayed over the old spot on re-entry - or, if its
   * build never settled, pulsed there for good. A new mode or another item forgets it; the status line still speaks.
   */
  useEffect(() => setAdded(undefined), [session.mode, session.dentalUnitId]);
  /** Every Add and Move still waiting for the build that makes it, each said when it lands (`supports/heldEdits.ts`). */
  const [heldEdits, setHeldEdits] = useState<readonly HeldEdit[]>([]);
  const holdEdit = useCallback((edit: HeldEdit) => setHeldEdits((current) => [...current, edit]), []);
  const [viewRequest, setViewRequest] = useState<ViewRequest>();
  /*
   * A FIT FRAMES THE MODEL IN WHAT THE DOCKS LEAVE (UX sweep A10). The caller's inset is a floor; the dock actually on
   * the right is measured at the moment of the request, so Step 1's orientation panel counts too.
   */
  const requestView = useCallback((kind: ViewRequest['kind'], rightInset?: number) => {
    const canvas = document.querySelector('.workspace--dental .viewport canvas')?.getBoundingClientRect();
    const docks = [...document.querySelectorAll('.workspace--dental .dental-side, .workspace--dental .edit-bar--orient')].map((dock) => dock.getBoundingClientRect());
    const inset = Math.max(rightInset ?? 0, kind !== 'bottom' && canvas ? measuredDockInset(canvas, docks) : 0);
    setViewRequest((current) => ({ kind, seq: (current?.seq ?? 0) + 1, ...(inset ? { rightInset: inset } : {}) }));
  }, []);
  // Contact tips view (Blender: Only Tip + Ctrl+Numpad 7): view only, settings and export untouched.
  /** Tips only: the user's choice, else on by itself below the plate (editing/view). */
  const [tips, setTips] = useState(TIPS_START);
  const onBelowPlate = useCallback((below: boolean) => setTips((state) => tipsCamera(state, below)), []);
  const [wireframe, setWireframe] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  /** The last click on a locked region: its panel's lock note pulses (a new seq restarts the pulse). */
  const [pulse, setPulse] = useState<{ panel: Panel; seq: number }>({ panel: 'left', seq: 0 });

  const activeUnit = scene.units.find((unit) => unit.id === scene.activeUnitId);
  const activeIndex = activeUnit ? scene.units.indexOf(activeUnit) : -1;
  // Debug section (dental only): the Step 1 evidence of the active model; shown only while its section is open.
  const debug = useDebugLayers(activeUnit?.source, session.mode === 'dental' ? session.dentalProfile : undefined);
  const debugShown = debug.open ? visibleLayers(debug.layers, debug.visible) : [];
  // Step 1 shows the model and the Debug layers only (PD.11).
  const orienting = isOrientationStep(session);
  /** Triangles of a heavy active object: the session refuses hand edits on it (Edit Mode, zones); generation and export still run. */
  const activeHeavy = activeUnit && meshTier(triangleCount(activeUnit), RUNTIME) === 'heavy' ? triangleCount(activeUnit) : undefined;
  const tipsContext = { zones: editMode === 'zones' };
  const tipsOnly = tipsButton(tips, tipsContext);
  // Support Edit Mode belongs to the active unit: it ends when that unit goes (delete, undo).
  // The selection empties on leaving a mode or changing the active object; ids that no longer
  // exist (undo, regeneration) drop out.
  useEffect(() => send({ type: 'activeUnitChanged', id: activeUnit?.id, heavy: activeHeavy }), [activeUnit?.id, activeHeavy, send]);
  // ---- Support meshes ------------------------------------------------------------------
  // Built in the preview worker from scene state; a unit keeps showing its previous mesh until
  // the new one arrives, and units that did not change are not rebuilt. Each mesh keeps the unit
  // version it was built from: its `dropped` contacts (zoned landings) decide the unit's contacts,
  // counts, checks and export plan, and a unit edited since shows its counts as still building.
  /**
   * A build is held with its geometry while its unit is being worked on, and RELEASED to its kept
   * facts once the unit is finished (`src/plate/releasedBuild.ts`). The map's value is the union, so
   * every reader has to say which it needs — and all but one need only the small fields.
   */
  const [built, setBuilt] = useState<ReadonlyMap<string, UnitBuild<HeldBuild>>>(new Map());
  const builtRef = useRef(built);
  builtRef.current = built;
  /** Unit versions whose build failed (the error is in the status line): their counts stop waiting. */
  const [failedBuilds, setFailedBuilds] = useState<ReadonlyMap<string, PrintUnit>>(new Map());
  /**
   * THE BUILDS THAT STILL CARRY GEOMETRY, and the meshes the viewport draws from them. A released
   * build is absent from both, which is what releasing MEANS - `plate/buildViews` says why, and
   * holds the rest of what is read off a build, tested without React.
   */
  const heldBuilds = useMemo(() => withGeometry(built), [built]);
  const supportMeshes = useMemo(() => meshesOf(heldBuilds), [heldBuilds]);
  /*
   * THE RELEASE IS BUILT AND NOT YET TRIGGERED, and that is deliberate.
   *
   * `releaseFinished` is correct and tested (`src/plate/releasedBuild.ts`). Its TRIGGER was wrong for
   * the app as it stands. `ObjectViewport` draws `supportMeshes.get(unit.id)` for EVERY unit on the
   * plate, so releasing a finished unit made its supports vanish from the plate — and after *Add
   * another aligner* the finished aligners sit there with their supports visible. That is a visible
   * regression on the flow that ships today, not a saving.
   *
   * The premise "one unit needs geometry because one inspect page is open at a time" is the JOB
   * DECK's premise (plan §0b), and the deck does not exist yet. Releasing on `dentalFinished` while
   * every unit is still drawn is releasing something still in use.
   *
   * TURN IT ON when a row's geometry is no longer drawn — i.e. when the deck shows thumbnails and one
   * inspected row carries the live mesh. Two things must land with it, both found by review:
   *   1. `problems` holds the full mesh per checked unit (`setProblems(... { unit, mesh, items })`),
   *      pruned only when the unit leaves the scene. Releasing the build frees nothing while that
   *      entry still points at the mesh, so the problems entry must be released in the same step.
   *   2. A released unit must be rebuildable: `useSupportBuilds`'s `requested` map refuses to rebuild
   *      an unchanged unit and `buildSettled` reports it settled, so returning to a released row would
   *      show no supports for ever. Its `requested` entry has to be cleared when it is re-opened.
   *
   * Shipping the mechanism without the trigger is the honest half: the saving is not claimed, and
   * nothing regresses.
   */
  /** The unit's contacts as its latest build left them (see `built`). */
  const contactsOf = useCallback((unit: PrintUnit) => {
    const { inArea: stepTwo, dentalPreview: preview } = areaRef.current;
    // Step 2 works on the tip preview's tips; the build of an earlier Step 3 does not count.
    if (stepTwo && unit.id === preview?.unitId) return contactsWith(withRekeyedHandWork(unit, preview.localPoints), preview.localPoints);
    return stepTwo ? NO_CONTACTS : unitContacts(unit, builtRef.current.get(unit.id)?.mesh);
  }, []);
  /** Whether the unit changed since its shown supports were built (counts follow once the build returns). */
  const building = (unit: PrintUnit) => isBuilding(built, failedBuilds, unit);
  // Build plate (Round C): the printer's plate, "Arrange plate" and the re-pack of an edited case.
  const plate = usePlateArrange({ units: scene.units, dispatch, setStatus });
  /** The active unit's build, geometry or not: what `unitContacts` and `hiddenByZones` read. */
  const activeBuild = activeUnit ? built.get(activeUnit.id)?.mesh : undefined;
  /**
   * THE ONE PLACE GEOMETRY IS ACTUALLY READ — `dentalRimCoverage`, `unresolved`,
   * `dentalStructureFallback` are all fields of a real mesh. Narrowed by a guard rather than cast, so
   * a released build reads as absent here and keeps its contacts everywhere else.
   */
  const activeMesh = hasGeometry(activeBuild) ? activeBuild : undefined;
  /** Step 3's rim verdict: a measured gap, nothing to say, or "could not measure" (`plate/buildViews`). */
  const dentalRimGap = rimGap(activeUnit, activeUnit ? built.get(activeUnit.id) : undefined);
  const targets = useCallback((current: PrintScene) => {
    const selected = current.units.filter((unit) => current.selectedUnitIds.includes(unit.id));
    return selected.length > 0 ? selected : current.units;
  }, []);

  // ---- Progress ------------------------------------------------------------------------
  // Every worker job reports to the job activity list (workers/jobActivity) by itself.
  const unitName = useCallback((unitId: string) => {
    const index = sceneRef.current.units.findIndex((unit) => unit.id === unitId);
    const unit = sceneRef.current.units[index];
    return unit ? `${resolveSettings(unit.settings).labelText || labelForIndex(index)} ${unit.name}` : 'unit';
  }, []);
  /** A unit's dental kind for the kind-aware problem lines: a denture unit says so, any other unit keeps the aligner words. */
  const unitKind = useCallback((unitId: string): DentalKind | undefined => (sceneRef.current.units.find((unit) => unit.id === unitId)?.denture ? 'denture' : undefined), []);

  // Step 1 Free transform (PD.11 S6): confirm marks the rotation as the operator's; Auto orient restores the stored pose.
  const free = useFreeTransform(`${session.dentalStage}:${session.dentalUnitId}`);
  // The denture job (src/denture) runs its steps, builds and exports in its own worker.
  const denture = useDentureJob({ dispatch, send, sceneRef, sessionRef, session, freeTransform: free.free, rotation: activeUnit?.transform.rotation, setStatus, requestView });

  // ---- Background work -----------------------------------------------------------------
  // Heavy work runs in workers by role: preview supports, export (full-resolution supports and
  // STL files), placement and checks (a small pool, one model per worker) and imports. Every
  // job reports to the job activity list; stale jobs are dropped or stopped.
  const workers = useRef<{ preview?: SupportMeshClient; export?: SupportMeshClient; analysis?: AnalysisClient; importer?: ImportClient }>({});
  const preview = useCallback(() => (workers.current.preview ??= new SupportMeshClient({ create: createMeshWorker, gate: HEAVY_JOBS })), []);
  const exporter = useCallback(() => (workers.current.export ??= new SupportMeshClient({ create: createMeshWorker, mode: 'per-job', gate: HEAVY_JOBS })), []);
  const analysis = useCallback(() => (workers.current.analysis ??= new AnalysisClient(createAnalysisWorker, undefined, undefined, HEAVY_JOBS)), []);
  /** "Any model": turn the active model onto its largest flat face (`src/anyModel/`, round 23). */
  const { layFlat, preview: previewLayFlat, endPreview: endLayFlatPreview, previewed: layFlatPreview } = useLayFlat({ analysis, sceneRef, dispatch, setStatusMessage });
  /**
   * THE BATCH (plan §0b step 3): one orientation detection per row once the purpose is pressed. Runs
   * only while the Items page is up — a batch for a list nobody is looking at would spend the
   * triangle budget the flow itself needs.
   */
  /**
   * WHAT EACH UNIT IS, resolved: the operator's answer, or the work the unit already carries.
   *
   * `unitPurposes` holds only what was SAID this sitting. A unit that has been through the flow, or
   * one reopened from a saved project, carries its own policy - and the walk caught the gap: Back out
   * of Step 1 left the worked-on row counting as unnamed, so the deck drew no Start key for it. The
   * rule is `src/items/rowPurpose.ts`, so the deck and the detector read ONE answer.
   */
  const resolvedPurposes = useMemo(() => purposesOf(scene.units, unitPurposes), [scene.units, unitPurposes]);
  /*
   * A FILE IN A DENTAL FLOW HAS THAT FLOW'S TYPE ON THE DECK (UX sweep A12). The bench's Aligner Support Production
   * prepares a file as an aligner, yet the deck showed it as "Choose..." with no Start - "1 file still needs a
   * category" about a file that was being prepared a moment ago. Entering the flow IS the answer, unlike a plain deck
   * drop, which the owner ruled must stay unanswered. Only an unanswered file is given it; an answer is never replaced.
   */
  useEffect(() => {
    const { dentalUnitId: unitId, dentalProfile: profile } = session;
    if (session.mode !== 'dental' || !unitId || !profile || resolvedPurposes.has(unitId)) return;
    setUnitPurposes((current) => (current.has(unitId) ? current : new Map(current).set(unitId, profile)));
  }, [session, resolvedPurposes]);
  const { states: batchDetected, retry: retryDetect } = useBatchDetect({
    units: startScreen === 'items' ? scene.units : NO_UNITS,
    purposes: resolvedPurposes,
    analysis,
    unitName,
    /*
     * A REFUSED ALIGNER, CLEANED AND ORIENTED (round 33): its mesh without collapsed triangles replaces the dropped one
     * as one history step, with the health line recomputed for it - only if the unit still holds the mesh that was
     * checked, so a file re-dropped or edited meanwhile is never overwritten by an answer about its old self.
     */
    onCleaned: (checked, source, diagnosis) => {
      const unit = sceneRef.current.units.find((candidate) => candidate.id === checked.id);
      if (!unit || unit.source !== checked.source) return false;
      dispatch({ type: 'unit/restore', unit: { ...unit, source, diagnosis } });
      return true;
    },
  });
  /*
   * THE DECK'S AUTO-GEN QUEUE (`src/autoGen/README.md`). It sits here, beside the detector whose
   * verdicts it reads, because both are about the DECK and both need the one purposes map - the
   * same reason `useBatchDetect` is here rather than inside `ItemsPage`.
   *
   * `atCap` IS THE MEMORY ALLOWANCE, not the model count. The count is fixed at import: auto-gen
   * adds no models, it adds SUPPORTS, and the peak the budget warns about already includes building
   * them (`src/items/deckBudget.ts`). So the question the queue has to ask is whether this case is
   * already over its allowance, in which case generating more is how the tab dies - the one silent
   * death that takes the session's work with it and explains nothing.
   */
  const deckBudget = useMemo(() => deckUsage(scene.units.map((unit) => unit.source.indices.length / 3)), [scene.units]);
  /*
   * THE OPERATOR'S SUPPORT RECIPES (`src/recipes/README.md`): the stored book, which card is set to
   * which, and the five things Step 3 can do to it. It sits here because both the deck's queue and
   * the step screens read the SAME selection - a card labelled "Thin" that is opened by hand must
   * get "Thin", or the editor and the queue have diverged, which is the one thing `stages.ts`
   * exists to prevent.
   */
  const recipes = useRecipes();
  const autoGen = useAutoGen({
    analysis, dispatch, sceneRef, purposes: resolvedPurposes, detected: batchDetected, atCap: deckBudget.overBudget,
    resolveRecipe: recipes.resolve,
  });
  /**
   * RE-ANSWERING ONE ROW, and the re-detect is the whole point of it rather than a side effect: the
   * answer IS what the detector is given, so a row re-answered without re-running still carries the
   * old answer's verdict - which is the state that told a denture to draw a rim in the first place.
   * `retryDetect` forgets the row so the queue takes it again, under the new answer.
   */
  /*
   * A TYPE CHANGE ON A WORKED ROW IS AN ACTION, ASKED FIRST (Fable's end-to-end audit, 2026-11-23). Supports built
   * with one type stayed on the row after another type was picked, under the new name - with one type per category
   * that could not happen; with saved types it did. The row names the type its work was BUILT with (rowPurpose
   * `purposeOfUnit`), so changing it means removing that work, exactly as Exit does (`exitCommands`), as one undoable
   * step - and that is said before it happens. Rows without dental work change at once, as before.
   */
  const [typeAsk, setTypeAsk] = useState<{ unitIds: string[]; profile: string; worked: number } | null>(null);
  /** The rows a type-change toast's Undo gives back: their detection verdict is the new type's, so they detect again. */
  const typeUndo = useRef<{ toastId: number; unitIds: string[] }>();
  /** The Undo toast for work a type change (or Any model) just removed; `unitIds` detect again if it is pressed. */
  const offerLostUndo = useCallback((lost: number, unitIds: string[]) => {
    if (lost === 0) return;
    // Its own kind (geocore 5ad4c23), not removeSupports: that one says "manual edits are kept", and exitCommands takes those too.
    const action: UndoAction = { kind: 'changeType', count: lost };
    setStatusMessage(undoToast(0, action).message);
    offerUndo(action);
    typeUndo.current = { toastId: toastSeq.current, unitIds };
  }, [offerUndo]);
  /** `cancelAnyRun`, read by `applyPurpose` above its declaration (it needs the placement plumbing set up below). */
  const cancelAnyRunRef = useRef<(unitId: string) => void>(() => undefined);
  const applyPurpose = useCallback((unitIds: readonly string[], profile: string) => {
    const changing = sceneRef.current.units.filter((unit) => unitIds.includes(unit.id) && holdsTypedWork(unit) && purposeOfUnit(unit, undefined) !== profile);
    // EVERY row whose type changes stops its auto-gen, worked or not: a card still in its first step holds no work yet,
    // kept running under the old type, and flipped the row back when it landed (Fable, 2026-11-23).
    for (const unitId of unitIds) if (resolvedPurposes.get(unitId) !== profile) autoGen.cancelIfRunning(unitId);
    // An Any model's run is its own runner, not auto-gen's: left alone, its placement landed generic supports on the card
    // now typed (UX sweep C4). Through a ref: `cancelAnyRun` is declared further down this component.
    for (const unitId of unitIds) cancelAnyRunRef.current(unitId);
    for (const unit of changing) if (unit.denture) denture.supports.leave(unit.id);
    const commands: SceneCommand[] = changing.flatMap((unit) => exitCommands(unit));
    // Any model cards whose supports this removes: they count as lost work for the Undo, like a typed row's (review 2026-12-01).
    const anyExited: PrintUnit[] = [];
    // A hand-chosen print angle belongs to the type it was chosen for, worked file or not (Codex R10, D6): a Step 1 file
    // holds no typed work, so `exitCommands` never reached it and the new type kept the old one's pose and its block.
    for (const unit of sceneRef.current.units) {
      if (unitIds.includes(unit.id) && unit.orientChosen && !changing.includes(unit) && resolvedPurposes.get(unit.id) !== profile) {
        commands.push({ type: 'unit/orientChosen', unitId: unit.id, hand: false });
      }
      /*
       * A TYPE ON AN "ANY MODEL" CARD ENDS ITS ANY MODEL (round 23): the marker goes, and so do supports placed over the
       * whole model, which belong to the answer being replaced - through the same exit as a typed row's work.
       */
      if (unitIds.includes(unit.id) && unit.anyModel) {
        if (unit.supports && !changing.includes(unit)) {
          commands.push(...exitCommands(unit));
          if (exitNeedsConfirm(unit)) anyExited.push(unit);
        }
        commands.push({ type: 'unit/anyModel', unitId: unit.id, anyModel: undefined });
      }
    }
    if (commands.length > 0) {
      dispatch({ type: 'batch', commands });
      // The deck has no Ctrl+Z (the keyboard handler stands down on a start screen), so the undo is OFFERED here - the
      // confirmation's "Undo brings it back" must be a control the operator can press. Offered for exactly the rows the
      // confirm asked about (`exitNeedsConfirm`): a row painted but not yet built lost work too (Fable, 2026-11-23).
      offerLostUndo(changing.filter((unit) => exitNeedsConfirm(unit)).length + anyExited.length,
        [...changing, ...anyExited].map((unit) => unit.id));
    }
    setUnitPurposes((current) => {
      const next = new Map(current);
      for (const unitId of unitIds) next.set(unitId, profile);
      return next;
    });
    for (const unitId of unitIds) retryDetect(unitId);
    setTypeAsk(null);
  }, [autoGen.cancelIfRunning, denture.supports.leave, dispatch, offerLostUndo, resolvedPurposes, retryDetect, sceneRef]);
  /*
   * "ANY MODEL" ON ONE CARD (owner, 2026-11-30; round 23, `src/anyModel/README.md`): no type, so the card's type answer
   * is dropped and the unit says Any model. The orientation batch and the dental queue then leave it alone by
   * construction (`purposesOf` skips it). Its own keys: Auto-gen lays it flat and supports it anywhere; Adjust opens it
   * in the plain editor.
   *
   * TRAP (review, 2026-12-01): the select offers Any model on EVERY card, worked ones too, and this used to set the
   * marker only - a card with dental supports kept its policy and supports under "Any model", and its Auto-gen then
   * placed through the dental job. It leaves its typed work the way a type change does, through the same question
   * and the same Undo.
   */
  const applyAnyModel = useCallback((unitIds: readonly string[]) => {
    const units = sceneRef.current.units.filter((unit) => unitIds.includes(unit.id) && !unit.anyModel);
    const commands: SceneCommand[] = [];
    for (const unit of units) {
      autoGen.cancelIfRunning(unit.id);
      if (unit.denture) denture.supports.leave(unit.id);
      if (holdsTypedWork(unit) || unit.supports) commands.push(...exitCommands(unit));
      // A hand-chosen print angle belongs to the type it was chosen for (Codex R10, D6), as in `applyPurpose`.
      else if (unit.orientChosen) commands.push({ type: 'unit/orientChosen', unitId: unit.id, hand: false });
      commands.push({ type: 'unit/anyModel', unitId: unit.id, anyModel: 'any' });
    }
    setUnitPurposes((current) => {
      if (!unitIds.some((unitId) => current.has(unitId))) return current;
      const next = new Map(current);
      for (const unitId of unitIds) next.delete(unitId);
      return next;
    });
    if (commands.length > 0) {
      dispatch({ type: 'batch', commands });
      offerLostUndo(units.filter((unit) => exitNeedsConfirm(unit)).length, units.map((unit) => unit.id));
    }
    setTypeAsk(null);
  }, [autoGen.cancelIfRunning, denture.supports.leave, dispatch, offerLostUndo, sceneRef]);
  const askOrApplyPurpose = useCallback((unitIds: string[], profile: string) => {
    // Ask only when something the operator would miss goes - supports or hand edits (`exitNeedsConfirm`, as Remove supports asks).
    // A policy straight from detection is still cleared, silently, so the row can take the new type. An Any model
    // card's supports count too (review, 2026-12-01): they went with no question and no Undo.
    const anyModel = profile === ANY_MODEL.value;
    const worked = sceneRef.current.units.filter((unit) => unitIds.includes(unit.id) && exitNeedsConfirm(unit) && (anyModel
      ? !unit.anyModel && (holdsTypedWork(unit) || unit.supports !== undefined)
      : (holdsTypedWork(unit) && purposeOfUnit(unit, undefined) !== profile) || (unit.anyModel !== undefined && unit.supports !== undefined))).length;
    if (worked > 0) setTypeAsk({ unitIds, profile, worked });
    else if (anyModel) applyAnyModel(unitIds);
    else applyPurpose(unitIds, profile);
  }, [applyAnyModel, applyPurpose, sceneRef]);
  const setRowPurpose = useCallback((unitId: string, profile: string) => askOrApplyPurpose([unitId], profile), [askOrApplyPurpose]);
  const cardAnyModel = useCallback((unitId: string) => askOrApplyPurpose([unitId], ANY_MODEL.value), [askOrApplyPurpose]);
  /*
   * AN ANY MODEL CARD'S AUTO-GEN, AS THE CARD SEES IT (round 29, Fable B over Codex N): the step it is on - 0 laying
   * flat, 1 placing - drawn as the dental card's percentage and Cancel, and nothing at all when it is not running. The
   * ref answers "already running?" at once; the state redraws the card.
   */
  const anyRunsRef = useRef(new Map<string, number>());
  const [anyRuns, setAnyRuns] = useState<ReadonlyMap<string, number>>(() => new Map());
  const setAnyRun = useCallback((unitId: string, step: number | undefined) => {
    if (step === undefined) anyRunsRef.current.delete(unitId);
    else anyRunsRef.current.set(unitId, step);
    setAnyRuns(new Map(anyRunsRef.current));
  }, []);
  /**
   * THE ROW PICTURES (plan §0b increment C), drawn one row at a time while the deck is on screen.
   * Same gate as the batch above and for the same reason: the dental flow shows no rows, so drawing
   * for it would spend time and GPU on pictures nobody sees.
   */
  const thumbnails = useThumbnails(scene.units, startScreen === 'items', supportMeshes);
  const importer = useCallback(() => (workers.current.importer ??= new ImportClient(createImportWorker)), []);
  useEffect(() => () => {
    // An import worker lives only while its import runs.
    const { preview: p, export: e, analysis: a } = workers.current;
    p?.dispose(); e?.dispose(); a?.dispose();
  }, []);

  const { generate, generateDental, landRetuned, generating, regenQueued, scheduleRegenerate, forgetPlacing, invalidate: invalidatePlacements } = useRegenerate({
    sceneRef, mode: editMode, targets, analysis, unitName, dispatch, offerUndo, setStatus, setStatusMessage,
  });
  // A density change in Step 3 lands the contacts the retune placed with the new strip, in one batch
  // (one rebuild); hand edits are kept where they still fit. Step 2 shows them as the tip preview.
  const dentalTuning = useDentalTuning(activeUnit, editMode === 'dental' && (session.dentalStage === 'area' || session.dentalStage === 'review'), analysis, dispatch, unitName,
    useCallback((unit: PrintUnit, policy: DentalPolicy, placement: PlacementResult | undefined) => {
      if (sessionRef.current.mode !== 'dental' || sessionRef.current.dentalStage !== 'review') return false;
      if (placement && landRetuned(unit, policy, placement)) return true;
      dispatch({ type: 'dental/set', unitId: unit.id, policy });
      scheduleRegenerate([unit.id]);
      return true;
    }, [dispatch, landRetuned, scheduleRegenerate]));
  const onDentalStructureChange = useCallback((structure: { treeEnabled: boolean; bracesEnabled: boolean }) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    if (unit?.dental?.kind !== 'two-contour' || (sessionRef.current.dentalStage !== 'area' && sessionRef.current.dentalStage !== 'review')) return;
    // `settingsOnly`: the region is carried through untouched, so the supports built from it are
    // still current and must not be marked out of date (see the command's own doc).
    dispatch({ type: 'dental/set', unitId: unit.id, policy: { ...unit.dental, structure }, settingsOnly: true });
  }, [dispatch, sceneRef, sessionRef]);
  const dentalPreviewState = useDentalPreview(activeUnit, editMode === 'dental' && session.dentalStage === 'area' && !dentalTuning.busy, analysis, unitName);
  const areaRisks = useAreaRisks(activeUnit, editMode === 'dental' && session.dentalStage === 'area' && !dentalTuning.busy, analysis, unitName);
  const dentalPreview = dentalPreviewState.kind === 'ready' ? currentDentalPreview(activeUnit, dentalPreviewState.preview) : undefined;

  /*
   * STEPS 1 AND 2 OPEN AT THE SIDE VIEW. The print angle is an angle to the BUILD PLATE, and the only view
   * that shows it as the angle it is, is the one where the plate is edge-on: from the front the tilt is a
   * foreshortening the eye cannot measure. It is requested once as the step opens, not held, so the reader
   * keeps whatever view they turn to afterwards.
   */
  const sideViewStage = editMode === 'dental' && session.dentalAligner === 'ready'
    && (session.dentalStage === 'aligner' || session.dentalStage === 'area') ? session.dentalStage : undefined;
  const openedAtSide = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (sideViewStage && sideViewStage !== openedAtSide.current) requestView('side', stepPanelInset(sessionRef.current));
    openedAtSide.current = sideViewStage;
  }, [sideViewStage, requestView]);

  // The tips that can be picked, deleted and counted: in Step 2 the tip preview's (with the unit's deletions and manual tips applied), else the build's.
  const inArea = editMode === 'dental' && session.dentalStage === 'area';
  // While a new preview loads, the last one's tips stay shown and pickable (a click in that window acts on them).
  const shownPreview = shownDentalPreview(dentalPreviewState, activeUnit);
  const areaContacts = useMemo(() => (inArea && activeUnit && shownPreview ? contactsWith(withRekeyedHandWork(activeUnit, shownPreview.localPoints), shownPreview.localPoints) : NO_CONTACTS), [inArea, activeUnit, shownPreview]);
  const builtContacts = useMemo(() => (activeUnit ? unitContacts(activeUnit, activeBuild) : []), [activeUnit, activeBuild]);
  const activeContacts = inArea ? areaContacts : builtContacts;
  const areaRef = useRef({ inArea, dentalPreview: shownPreview });
  areaRef.current = { inArea, dentalPreview: shownPreview };
  useEffect(() => send({ type: 'contactsChanged', contacts: activeContacts }), [activeContacts, send]);
  /** Supports the active object's zones hide, in the build the viewport shows. */
  const zonesHidden = useMemo(() => (activeUnit ? hiddenByZones(activeUnit, activeBuild) : 0), [activeUnit, activeBuild]);
  const activeSettings = useMemo(() => resolveSettings(activeUnit?.settings), [activeUnit?.settings]);
  // The Support shape region and the header count (editing/shapeEdit): the supports selected in Support Edit Mode, else the defaults.
  const activeIds = useMemo(() => activeContacts.map((contact) => contact.id), [activeContacts]);
  const selectedIds = useMemo(() => (editing ? liveSelection(selection, activeIds) : []), [activeIds, editing, selection]);
  const activeOverrides = activeUnit?.contactSettings ?? NO_OVERRIDES;
  const customisedActive = customisedAmong(activeOverrides, activeIds).length;
  const customisedSelected = customisedAmong(activeOverrides, selectedIds).length;
  const shapeRegion = useMemo(() => ({
    view: shapeView(activeSettings, activeOverrides, selectedIds),
    rep: selectedIds[0] === undefined ? activeSettings : withShape(activeSettings, activeOverrides[selectedIds[0]]) as LiveSupportSettings,
  }), [activeOverrides, activeSettings, selectedIds]);
  /** The objects the header count speaks of: the selected objects, else the active one; in Support Edit Mode the active one. */
  const bandCounts = useMemo(() => {
    const scoped = !editing && scene.selectedUnitIds.length > 0 ? scene.units.filter((unit) => scene.selectedUnitIds.includes(unit.id)) : activeUnit ? [activeUnit] : [];
    return scopeCounts(scoped.map((unit) => ({ ids: unitContacts(unit, built.get(unit.id)?.mesh).map((contact) => contact.id), overrides: unit.contactSettings })));
  }, [activeUnit, built, editing, scene.selectedUnitIds, scene.units]);

  // ---- Support check (components/useSupportChecks) -------------------------------------
  /** Frame a check finding in the viewport. The seq is what makes a repeat press a fresh request. */
  const focusSpot = useCallback((point: [number, number, number], area: number) =>
    setFocus((current) => ({ point, area, seq: (current?.seq ?? 0) + 1 })), []);
  const {
    problems, listedProblems, outOfDate, runCheck, checkSupports, showProblem, fixProblem, noteAdded, isRechecking, forgetProblems,
  } = useSupportChecks({
    sceneRef, sessionRef, units: scene.units, activeUnitId: scene.activeUnitId,
    editMode: editing ? 'edit' : editMode, analysis, dentureClient: denture.client,
    built, failedBuilds, builtRef, targets, unitName, send, dispatch, focusSpot, setStatus, setStatusMessage,
  });

  /** A unit left the scene: stop its work and free what the workers hold for it. */
  /** A unit left the scene: free what the workers and the other hooks hold for it. */
  const forgetUnit = useCallback((unitId: string) => {
    workers.current.preview?.forget(unitId);
    workers.current.export?.forget(unitId);
    workers.current.analysis?.cancel(`place:${unitId}`);
    workers.current.analysis?.cancel(`dental-place:${unitId}`);
    workers.current.analysis?.cancel(`check:${unitId}`);
    forgetPlacing(unitId);
    forgetProblems(unitId);
  }, [forgetPlacing, forgetProblems]);

  /**
   * WHEN SUPPORTS GET REBUILT: the settling delay, the build a slid denture keeps, and the pruning
   * of a unit that has left (`components/useSupportBuilds`). The maps stay here because their
   * readers are here; the rules about when to ask for a build do not belong in a component.
   */
  useSupportBuilds({
    units: scene.units, builtRef, setBuilt, setFailedBuilds, preview,
    dentureBuild: denture.supports.build, unitName, forgetUnit, setStatusMessage,
  });

  /*
   * A CLICKED OR MOVED SUPPORT IS SAID ONCE ITS BUILD HAS LANDED (`supports/heldEdits.ts`): until then its ring stays
   * open, and then the status says "Support added." / "Support moved." or that the build could not make it there. Left
   * out, nothing new is drawn - the edit must not look as though it was ignored, so the sentence names the mark the
   * problem list puts on it. EVERY held edit is judged, not only the ring's: a second Add used to take the first one's
   * answer with it (cia MD-08).
   */
  useEffect(() => {
    if (heldEdits.length === 0) return;
    const { waiting, settled, leftOutUnits, line } = settleHeldEdits(heldEdits, (unitId) => {
      const unit = scene.units.find((candidate) => candidate.id === unitId);
      const build = built.get(unitId);
      return {
        ...(unit ? { scene: { manual: unit.manual } } : {}),
        // A released (kept) build keeps its left-out list (`plate/releasedBuild.ts`), so it answers an edit the same way.
        ...(build ? { build: { manual: build.unit.manual, leftOut: build.mesh.leftOut ?? [] } } : {}),
        // Identity, as `dentalBuildFailed` reads it: only a failure of the unit as it stands answers this edit.
        failed: Boolean(unit && failedBuilds.get(unit.id) === unit),
      };
    });
    if (settled.length === 0) return;
    setHeldEdits(waiting);
    setAdded((current) => (current?.pending && settled.some((edit) => edit.unitId === current.unitId && edit.contactId === current.contactId)
      ? { ...current, pending: false } : current));
    // The mark is the check's "Supports left out" entry, read from the build's `leftOut` (editing/omittedProblem.ts). It
    // exists only once a check has run on the object, so one is run where none has (UX sweep A4: a freshly opened
    // project said "the spot is marked" over no mark). After that the re-check effect keeps it current.
    for (const unit of scene.units) if (leftOutUnits.includes(unit.id) && !problems.has(unit.id)) void runCheck([unit]).catch(() => undefined);
    if (line) setStatus(line.key);
  }, [heldEdits, built, failedBuilds, scene.units, setStatus, problems, runCheck]);


  // ---- Dental Steps 1 and 2 (orient, detect the area): components/useDentalFlow ------------
  /*
   * `'missing'` BECOMES THE TYPE'S OWN NUMBERS HERE, and only here. The QUEUE must stop on it - it
   * runs unattended, so there is nobody to notice - but the step screens have the operator in front
   * of them with the settings panel open, which is where the problem is said in words. Refusing to
   * let them work because a stored list could not be read would be the worse answer.
   */
  const recipeFor = useCallback((unitId: string) => {
    /*
     * A UNIT ALREADY SETTLED ON THIS TYPE KEEPS ITS OWN NUMBERS, and leaving that out made the
     * editor silently undo work: move a slider in Step 3, go Back to repaint, press Next, and the
     * re-accept wrote the recipe over the edit with no warning. Under Type default the same edit
     * survived, which is the two paths disagreeing about the operator's own work.
     *
     * The recipe still governs the FIRST accept, which is where it belongs, and Step 3's own row is
     * the explicit way to apply one afterwards - a press, not a side effect.
     */
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (unit?.dental?.profileId !== undefined && unit.dental.profileId === sessionRef.current.dentalProfile) return undefined;
    const recipe = recipes.resolve(unitId);
    return recipe === 'missing' ? undefined : recipe;
  }, [recipes, sceneRef, sessionRef]);
  const dentalFlow = useDentalFlow({ analysis, dispatch, send, sceneRef, sessionRef, session, setStatus, requestView, setGizmoMode, unitName, recipeFor });
  // `orientFlow` is the Step 1 flow of the job in the step (the denture job's own, src/denture).
  const orientFlow = denture.active ? denture.orient : dentalFlow;
  const orientRef = useRef(orientFlow);
  orientRef.current = orientFlow;
  const dentalFree: DentalFreeControls = { on: free.free, asking: free.asking, ask: free.ask, cancel: free.cancel,
    confirm: () => { orientFlow.markHand(); free.confirm(); }, autoOrient: () => { orientFlow.useDetected(); free.leave(); } };
  // Read at call time: the start screen sends the job and its file in one step, before a render.
  const startDentalAligner = useCallback((unit: PrintUnit) => (isDentureJob(sessionRef.current.dentalProfile) ? denture.orient.start(unit) : dentalFlow.startAligner(unit)), [denture.orient.start, dentalFlow.startAligner]);
  /*
   * EDIT RIM'S DETECT AGAIN (docs/EDIT-WORKFLOW-PLAN.md section 7). After Draw the rim by hand it goes back to the
   * detected rim. On a rim the operator drew, or none found, it runs Step 1's detection again - and REPLACES THE
   * DRAWING ONLY WHEN DETECTION FINDS A RIM (Codex's condition): the drawn rim stays on the unit and the drawing stays
   * as it was until the answer is in (the effect below), so "nothing found" costs the operator nothing.
   */
  const redetecting = useRef<string | undefined>(undefined);
  const checkingRim = useRef(false);
  const redetect = (unit: PrintUnit) => {
    redetecting.current = unit.id;
    send({ type: 'backDental' });
    return startDentalAligner(unit);
  };
  /*
   * ON THE DETECTED RIM - and on ANY aligner rim inside an Edit detour - Detect again runs detection in the worker and
   * compares (`detectAgain.ts`). It changes nothing unless the answer is a different rim, and then only from Step 1,
   * whose job taking a rim is. Inside an Edit detour there is no Step 1 to land in, so a different rim is named with
   * the way that does take it (Change print angle), and the operator's drawing is never replaced from there.
   */
  const checkDetectedRim = (unit: PrintUnit, drawn = false) => {
    const { dentalProfile, dentalProposal } = sessionRef.current;
    if (!dentalProfile || checkingRim.current) return;
    checkingRim.current = true;
    const current = unit.dental?.rim ?? dentalProposal?.rim;
    setStatus('Detecting the rim again…');
    void analysis().dentalOrient(`dental-rim-check:${unit.id}`, unit.source, dentalProfile, { key: 'Orienting {name}', vars: { name: unit.name } })
      .then((result) => {
        const check = compareDetectedRim(current, result?.kind === 'oriented' ? result.proposal.rim : undefined);
        const here = sessionRef.current;
        // Taken only if the operator is still on this rim, in Step 1's detour - never after they have left it.
        if (check === 'different' && !here.dentalEditing && here.dentalStage === 'rim' && here.dentalUnitId === unit.id) return redetect(unit);
        setStatus(rimCheckText(check, drawn));
      }, () => setStatus(rimCheckText('none', drawn)))
      .finally(() => { checkingRim.current = false; });
  };
  const detectRimAgain = () => {
    const { dentalUnitId, dentalRimCase, dentalProfile } = sessionRef.current;
    const unit = sceneRef.current.units.find((candidate) => candidate.id === dentalUnitId);
    if (!unit) return;
    if (isDentureJob(dentalProfile)) return denture.rim.detectAgain();
    if (dentalRimCase === 'detected') return checkDetectedRim(unit);
    // An Edit detour cannot reach Step 1, so a drawn rim there is compared too, and the drawing is never replaced.
    if (sessionRef.current.dentalEditing && dentalRimCase !== 'by-hand') return checkDetectedRim(unit, true);
    if (dentalRimCase === 'by-hand') {
      if (unit.rimDraft) dispatch({ type: 'rim/clear', unitId: unit.id });
      send({ type: 'setDentalRimByHand', byHand: false });
      return setStatus('Back to the detected rim.');
    }
    return redetect(unit);
  };
  useEffect(() => {
    const unitId = redetecting.current;
    if (!unitId || session.dentalUnitId !== unitId || session.dentalAligner !== 'ready') return;
    redetecting.current = undefined;
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (session.dentalStage === 'aligner' && session.dentalProposal && unit) {
      // Found: the drawn rim and any drawing give way to detection's, as one step.
      dispatch({ type: 'batch', commands: [
        ...(keepsManualArea(unit, session.dentalProfile) ? [{ type: 'dental/clear' as const, unitId }] : []),
        ...(unit.rimDraft ? [{ type: 'rim/clear' as const, unitId }] : []),
      ] });
      // Painted stamps go with the drawn rim (`dental/clear`), so the line names both when there were any (UX sweep C4).
      // A detected rim replaced by a different one had no drawing to replace, and the line must not claim one.
      const drew = Boolean(unit.rimDraft) || keepsManualArea(unit, session.dentalProfile);
      setStatus(!drew ? 'Rim detected again.'
        : keepsManualArea(unit, session.dentalProfile) && opensAtArea(unit, session.dentalProfile)
          ? 'Rim detected again. It replaces the rim you drew and the area you painted.'
          : 'Rim detected again. It replaces the rim you drew.');
    } else {
      setStatus('No rim was found. Your drawing is kept.');
    }
  }, [session.dentalAligner, session.dentalProposal, session.dentalStage, session.dentalUnitId, session.dentalProfile, setStatus]);

  /*
   * STEP 1 SHOWS THE SUPPORTS THE ANGLE WOULD NEED, AND PLACES THEM AGAIN EVERY TIME THE ALIGNER TURNS.
   * Judging a print angle means judging the supports it calls for, and until now Step 1 showed none: the
   * cones only appeared in Step 2, after the angle had already been accepted.
   *
   * The placement is the SAME job Step 2 runs, on the SAME hook, so there is no second placement path to
   * keep in step. All it needed was a unit carrying the area Step 1 detected as a preview (held in the flow
   * hook, deliberately out of the scene and so out of undo) in place of an accepted policy. The unit object
   * is rebuilt whenever the aligner's rotation changes, which is what makes `useDentalPreview` run again -
   * debounced by 180 ms there, so a drag places once when it settles and not once per frame, and the last
   * placement stays on screen until the new one lands rather than blinking out.
   */
  /*
   * THE HELD PREVIEW IS SHOWN ONLY FOR THE TYPE IN FORCE (UX sweep C6). It is detected for one type; Next already
   * refuses a held area of another type (`useDentalFlow` next), but the scene, the tips and the legend drew it
   * after a type switch on Step 1 - the old type's area under the new type's name.
   */
  const heldArea = dentalFlow.areaPreview?.profile === session.dentalProfile ? dentalFlow.areaPreview : undefined;
  // Read by Snap rim at click time: the detected area Edit rim draws at Step 1 is this preview, not yet `unit.dental`.
  const heldAreaRef = useRef(heldArea);
  heldAreaRef.current = heldArea;
  const stepOneArea = editMode === 'dental' && session.dentalStage === 'aligner' && session.dentalAligner === 'ready'
    ? heldArea : undefined;
  /*
   * THE UNIT'S OWN AREA WINS OVER THE HELD DEFAULT (UX sweep C5). Back from Step 2 keeps the tuned or painted area on
   * the unit (`keptDentalWork`), and Step 1 drew that area while placing its tips from the held default - tips that
   * matched nothing on screen. The same rule Next uses: the unit's own work wins.
   */
  const stepOneUnit = useMemo(() => {
    if (!activeUnit || stepOneArea?.unitId !== activeUnit.id) return undefined;
    const own = session.dentalProfile !== undefined && keptDentalWork(activeUnit, session.dentalProfile) !== undefined;
    return own ? activeUnit : { ...activeUnit, dental: stepOneArea.policy };
  }, [activeUnit, stepOneArea, session.dentalProfile]);
  const stepOnePreviewState = useDentalPreview(stepOneUnit, Boolean(stepOneUnit), analysis, unitName);
  const stepOneTips = shownDentalPreview(stepOnePreviewState, stepOneUnit)?.localPoints;
  // Only once the placement has outstayed a reader's patience: a bar flashing on every nudge of the dial
  // would make a steady scene flicker. See src/ui/useSlowJob.ts.
  const stepOnePlacing = useSlowJob(stepOnePreviewState.kind === 'loading');
  /*
   * WHY THIS ANGLE, for the debug tool: what the print-angle search measured at the row the dial is on.
   * The scan is already in memory, so this reads it and runs nothing (src/dental/angleEvidence.ts).
   */
  const stepOneTilt = orientFlow.tilt;
  const stepOneAngle = useMemo(() => (
    editMode === 'dental' && session.dentalStage === 'aligner' && stepOneTilt?.status === 'ready'
      ? angleEvidence(stepOneTilt.scan, stepOneTilt.index) : undefined
  ), [editMode, session.dentalStage, stepOneTilt]);

  /*
   * THE ANGLE MARK IN THE SCENE - the arc, its two lines and the big reading - and WHEN IT IS OFF.
   *
   * It reads out the angle the SEARCH settled on. In Free transform the reader has taken the aligner off
   * that pose and is turning it by hand with the gizmo, so a large number still standing in the scene would
   * be reporting an angle that is no longer the one on screen - the worst kind of wrong, because it is
   * drawn in the place the reader learned to trust. The dial hides in Free transform for exactly this
   * reason; the reading now hides with it, from the moment the confirm prompt opens.
   */
  const sceneAngle = editMode === 'dental' && session.dentalStage === 'aligner' && !free.free && !free.asking
    && activeUnit && orientFlow.tilt?.unitId === activeUnit.id && orientFlow.tilt.status === 'ready'
    ? { unitId: activeUnit.id, deg: orientFlow.tilt.scan.rows[orientFlow.tilt.index]!.tiltDeg }
    : undefined;

  // ---- Import (components/useImportFiles) ---------------------------------------------
  /**
   * A refusal because a mode owns the scene pulses the left panel, whose lock note says why and how
   * out. One callback, because both an import and a project opened mid-mode refuse that way.
   */
  const pulseLeftPanel = useCallback(() => setPulse((current) => ({ panel: 'left', seq: current.seq + 1 })), []);
  const { importFiles, useSelectedAligner } = useImportFiles({
    sceneRef, sessionRef, units: scene.units, send, dispatch, importer, startDentalAligner,
    pulseLeftPanel, setStatus, setStatusMessage,
  });

  importRef.current = importFiles;

  const replaceWith = useCallback((next: PrintScene) => dispatchHistory({ type: 'replace', scene: next }), []);
  const refuseWhileBusy = useCallback((message: Message) => {
    pulseLeftPanel();
    setStatusMessage(message);
  }, [pulseLeftPanel]);
  const closeStart = useCallback(() => setStartScreen(null), []);
  const { openProject, saveProject, chooseProject, savedUnit } = useProjectFile({ sceneRef, modeRef: sessionRef, replace: replaceWith, setStatusMessage, offerUndo, refused: refuseWhileBusy, scene, onOpened: closeStart });

  /*
   * THE SAVE, LEFT WHERE A CRASH CAN STILL REACH IT (audit MIXO-04, `src/rescue.ts`).
   *
   * An uncaught render error unmounts this whole tree, so `AppBoundary` renders with no way back
   * into this component - and the scene lives here and nowhere else. Published only while there IS
   * something to lose, so the stopped screen never shows a Save button over an empty plate.
   *
   * NO CLEANUP, deliberately: the unmount this has to survive IS the crash. Clearing the slot on
   * the way out would take the save away at the one moment it is needed.
   */
  useEffect(() => { publishSceneSave(scene.units.length > 0 ? saveProject : undefined); }, [saveProject, scene.units.length]);

  // ---- Commands ------------------------------------------------------------------------
  const forTargets = useCallback((make: (unit: PrintUnit) => SceneCommand | undefined, edit?: string) => {
    const commands = targets(sceneRef.current).map(make).filter((command): command is SceneCommand => command !== undefined);
    if (commands.length > 0) dispatch({ type: 'batch', commands }, edit);
    return commands.length;
  }, [dispatch, targets]);

  const changeSettings = useCallback((change: (settings: LiveSupportSettings) => LiveSupportSettings, regenerate: boolean, edit?: string) => {
    const units = targets(sceneRef.current);
    forTargets((unit) => ({ type: 'settings/set', unitId: unit.id, settings: change(resolveSettings(unit.settings)) as SupportSettings }), edit);
    // Support Edit Mode keeps the supports it shows: a placement change waits for the next Generate.
    if (regenerate && sessionRef.current.mode !== 'edit') scheduleRegenerate(units.filter((unit) => unit.supports).map((unit) => unit.id));
  }, [forTargets, scheduleRegenerate, targets]);

  /**
   * Lift height outside Support Edit Mode: placement never depends on it, so a placed unit is only
   * raised or lowered, in the batch that sets it (one rebuild, no placement job); a unit with other
   * placement changes pending is placed again as before.
   */
  const changeLift = useCallback((value: number, edit?: string) => {
    const commands: SceneCommand[] = [];
    const again: string[] = [];
    for (const unit of targets(sceneRef.current)) {
      const settings = updateSetting(resolveSettings(unit.settings), 'liftHeight', value);
      commands.push({ type: 'settings/set', unitId: unit.id, settings: settings as SupportSettings });
      const lifted = liftCommands(unit, settings);
      if (lifted) commands.push(...lifted);
      else if (unit.supports) again.push(unit.id);
    }
    if (commands.length > 0) dispatch({ type: 'batch', commands }, edit);
    scheduleRegenerate(again);
  }, [dispatch, scheduleRegenerate, targets]);

  const onSettingChange = useCallback(<K extends SettingKey>(key: K, value: LiveSupportSettings[K], edit?: string) => {
    if (key === 'liftHeight' && sessionRef.current.mode !== 'edit') return changeLift(value as number, edit);
    changeSettings((settings) => updateSetting(settings, key, value), PLACEMENT_KEYS.includes(key), edit);
  }, [changeLift, changeSettings]);

  const removeSupports = () => {
    send({ type: 'leave' });
    const count = forTargets((unit) => (unit.supports ? { type: 'supports/remove', unitId: unit.id } : undefined));
    if (!count) return setStatus('No supports to remove.');
    setStatusMessage(undoToast(0, { kind: 'removeSupports', count }).message);
    offerUndo({ kind: 'removeSupports', count });
  };
  const clearManual = () => {
    const cleared = { added: 0, removed: 0, customised: 0 };
    const count = forTargets((unit) => {
      /*
       * ONE PREDICATE DECIDES WHETHER A UNIT CARRIES HAND WORK, and this used to be a second copy of
       * it written inline. `backNeedsConfirm` is the same question Back out of Step 3 asks before it
       * discards, and two spellings of one rule are two things that can drift apart - with the guard
       * as the half that matters.
       */
      if (!backNeedsConfirm(unit)) return undefined;
      /*
       * THE COUNTS ARE NOT THE PREDICATE, and the difference is deliberate rather than an oversight.
       * `unitRemovedCount` counts the deletions that actually HIDE a placed point, which is what the
       * operator will see come back; the predicate reads `deleted.length`, which is whether any hand
       * work is recorded at all. A deletion of a point that is not currently placed hides nothing, so
       * a unit can truthfully carry hand work and report 0 removed.
       */
      cleared.added += unit.manual.length;
      cleared.removed += unitRemovedCount(unit);
      cleared.customised += Object.keys(unit.contactSettings).length;
      return { type: 'supports/clear-manual', unitId: unit.id };
    });
    if (!count) return setStatus('No manual edits to clear.');
    setStatusMessage(undoToast(0, { kind: 'clearManual', ...cleared }).message);
    offerUndo({ kind: 'clearManual', ...cleared });
  };
  const deleteUnits = useCallback(() => {
    const ids = sceneRef.current.selectedUnitIds;
    if (ids.length === 0) return;
    dispatch({ type: 'batch', commands: ids.map((unitId) => ({ type: 'unit/remove' as const, unitId })) });
    setStatusMessage(undoToast(0, { kind: 'deleteObjects', count: ids.length }).message);
    offerUndo({ kind: 'deleteObjects', count: ids.length });
  }, [dispatch, offerUndo]);
  /** One stroke is one undo step, on the active object only. */
  const onZoneStroke = useCallback((unitId: string, stamps: ZoneStamp[]) => {
    if (sessionRef.current.mode !== 'zones' || unitId !== sceneRef.current.activeUnitId || stamps.length === 0) return;
    dispatch({ type: 'zones/add', unitId, stamps });
    setStatus(stamps[stamps.length - 1]!.kind === 'paint' ? 'Zone painted: automatic supports inside are hidden.' : 'Zone erased.');
  }, [dispatch, setStatus]);
  // Step 2's stroke and tool keys live in Step 2's folder (`src/dental/area/useAreaPainting.ts`).
  const { onDentalStroke, onAreaCommand } = useAreaPainting({ session: sessionRef, scene: sceneRef, dispatch, send, setStatus });
  const clearActiveZones = useCallback(() => {
    const unitId = sceneRef.current.activeUnitId;
    if (!unitId || !sceneRef.current.units.find((unit) => unit.id === unitId)?.zones.length) return;
    dispatch({ type: 'zones/clear', unitId });
    setStatus('No-support zones cleared.');
    offerUndo({ kind: 'clearZones', hidden: zonesHidden });
  }, [dispatch, offerUndo, setStatus, zonesHidden]);

  const onSelect = useCallback((unitId: string | null, additive: boolean) => {
    const current = sceneRef.current;
    const { mode } = sessionRef.current;
    if (mode !== 'off') {
      if (unitId !== current.activeUnitId) setStatusMessage(busyStatus(mode));
      return;
    }
    if (unitId === null) return dispatch({ type: 'selection/set', unitIds: [] });
    const ids = additive
      ? (current.selectedUnitIds.includes(unitId) ? current.selectedUnitIds.filter((id) => id !== unitId) : [...current.selectedUnitIds, unitId])
      : [unitId];
    const active = ids.includes(unitId) ? unitId : ids[ids.length - 1];
    if (ids.join() === current.selectedUnitIds.join() && active === current.activeUnitId) return;
    dispatch({ type: 'selection/set', unitIds: ids, ...(active ? { activeUnitId: active } : {}) });
  }, [dispatch]);

  const onTransform = useCallback((unitId: string, transform: ModelTransform) => {
    /*
     * THE STATUS LINE ASKS THE SAME FUNCTION THE REDUCER OBEYS. It used to say "Regenerate to
     * re-plant supports after a rotation", which is now false: the reducer removes them on a
     * re-orient, so the line has to report a deletion and where the way back is. Deriving it from
     * `reorients` rather than from "did the user rotate" is what keeps the two from disagreeing -
     * including on a spin about the vertical, which keeps the supports and must not claim otherwise.
     */
    const before = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    const cleared = Boolean(before?.supports) && before !== undefined && reorients(before.transform.rotation, transform.rotation);
    dispatch({ type: 'transform/set', unitId, transform });
    setStatus(cleared
      ? 'Rotated, and its supports were removed: supports belong to one orientation. Undo brings them back, or Generate to re-plant them.'
      : 'Object moved with its supports.');
  }, [dispatch]);

  /**
   * Step 2, Add: a manual tip at the click, snapped to the nearest suggested or shown tip within Click
   * reach (it takes that tip's point and normal, and that tip is deleted in the same step so the two never
   * stand together); otherwise at the exact hit. A spot that faces up gets a warning on the status line.
   */
  // The two edits of rim define mode; its own module owns them (src/dental/rim/useRimDrawing.ts).
  // A denture's Done stores its drawn rim instead (step 10, src/denture/steps/orient/useDentureRim.ts).
  const dentureRimDone = useMemo(() => ({ active: () => isDentureJob(sessionRef.current.dentalProfile), done: denture.rim.done }), [denture.rim.done]);
  const { onRimPoint, onRimPath, onRimSelect, onRimCommand } = useRimDrawing({ session: sessionRef, scene: sceneRef, dispatch, send, setStatus, recipeFor, dentureDone: dentureRimDone,
    areaPreview: (unitId) => (heldAreaRef.current?.unitId === unitId ? heldAreaRef.current.policy : undefined) });

  /*
   * What a pointer does to supports - add, remove, pick - in one module (src/supports/useSupportEdits.ts).
   * The dependency list is long on purpose: it names what support editing actually reaches for, which
   * was invisible while these nine callbacks sat loose among everything else in this file.
   */
  const { onAddContact, onRemoveContact, onEditMiss, onPickTip, onErase, onToggleContact, onMoveTip, onMoveTipCancelled } = useSupportEdits({
    session: sessionRef, scene: sceneRef, area: areaRef, dispatch, send, setStatus, setStatusMessage, contactsOf, setAdded, noteAdded, holdEdit,
  });

  /** A Drag over press with no support bodies to hit: while the object's supports are being built, say so. */
  const onNoBodies = () => {
    if (activeUnit && building(activeUnit)) setStatusMessage(BUILDING_STATUS);
  };

  const onPaint = useCallback((unitId: string, ids: readonly string[], mode: BrushMode) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    if (!selectsTips(sessionRef.current) || !unit || unit.id !== sceneRef.current.activeUnitId) return;
    // A support deleted a moment ago can still be drawn until the mesh rebuilds.
    const alive = new Set(contactsOf(unit).map((contact) => contact.id));
    send({ type: 'paint', ids: ids.filter((id) => alive.has(id)), mode });
  }, [contactsOf, send]);

  /** Clear selection (button or Esc): at once, with Undo on a toast when anything was selected. */
  const clearSelection = useCallback(() => {
    const ids = [...sessionRef.current.selection];
    const unitId = sessionRef.current.activeUnitId;
    send({ type: 'clearSelection' });
    if (ids.length > 0 && unitId) offerUndo({ kind: 'clearSelection', ids, unitId });
  }, [offerUndo, send]);

  const undoToastAction = useCallback(() => {
    const current = toast;
    setToast(undefined);
    if (!current) return;
    if (current.action.kind !== 'clearSelection') {
      // "Leave the mode" only where a mode is open: the deck's toast (Remove file) has none, and the line sent the
      // reader looking for one (UX sweep B8).
      if (!undo()) setStatus(sessionRef.current.mode === 'off' ? 'Nothing to undo.' : 'Nothing to undo here: leave the mode to undo earlier steps.');
      else {
        // The deck's status line still said "Removed..." after Undo had brought the work back.
        if (startScreen === 'items') setStatus(START_HINT.items);
        // The rows got their old work, and so their old type, back; the detector still held the new type's verdict.
        if (typeUndo.current?.toastId === current.id) typeUndo.current.unitIds.forEach(retryDetect);
      }
      typeUndo.current = undefined;
      return;
    }
    // Supports deleted since are not selected again.
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.activeUnitId);
    const alive = new Set(unit ? contactsOf(unit).map((contact) => contact.id) : []);
    send({ type: 'restoreSelection', ids: current.action.ids.filter((id) => alive.has(id)) });
  }, [contactsOf, retryDetect, send, setStatus, startScreen, toast, undo]);
  // The toast goes once its Undo would undo something else (a later edit, undo, leaving the mode).
  useEffect(() => {
    if (!toast) return;
    const now = { scene: history.present, mode: editMode, activeUnitId: activeUnit?.id, selectionSize: selection.size };
    if (!toastAlive(toast, now)) setToast(undefined);
    else if (toast.action.kind !== 'clearSelection' && toast.scene === undefined) setToast({ ...toast, scene: history.present });
  }, [activeUnit?.id, editMode, history.present, selection.size, toast]);

  // Exactly the selected supports go, in one undo step; the tool stays as it was.
  const deleteSelected = useCallback(() => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    if (!unit) return;
    const alive = new Set(contactsOf(unit).map((contact) => contact.id));
    const ids = [...selection].filter((id) => alive.has(id));
    send({ type: 'clearSelection' });
    if (ids.length === 0) return;
    dispatch({ type: 'batch', commands: deleteCommands(unit, ids) });
    setStatus('Deleted 1 support.', { n: ids.length }, 'Deleted {n} supports.');
  }, [contactsOf, dispatch, selection, send, setStatus]);

  /** A committed Support shape value: the selected supports' own, or, with none selected, the object's defaults. */
  const onShapeChange = useCallback(<K extends SettingKey>(key: K, value: LiveSupportSettings[K], edit?: string) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    const ids = unit && editsSupports(sessionRef.current) ? liveSelection(sessionRef.current.selection, contactsOf(unit).map((contact) => contact.id)) : [];
    if (!unit || ids.length === 0) return onSettingChange(key, value, edit);
    const patch = shapePatch(shapeView(resolveSettings(unit.settings), unit.contactSettings, ids), key as ShapeKey, value as never);
    if (patch) dispatch({ type: 'contactSettings/set', unitId: unit.id, contactIds: ids, patch }, edit);
  }, [contactsOf, dispatch, onSettingChange]);

  const resetSelected = useCallback(() => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
    if (!unit || !editsSupports(sessionRef.current)) return;
    const ids = customisedAmong(unit.contactSettings, liveSelection(sessionRef.current.selection, contactsOf(unit).map((contact) => contact.id)));
    if (ids.length === 0) return;
    dispatch({ type: 'contactSettings/reset', unitId: unit.id, contactIds: ids });
    const message = { key: 'Reset 1 support to the defaults.', other: 'Reset {n} supports to the defaults.', vars: { n: ids.length } };
    setStatusMessage(message);
    offerUndo({ kind: 'resetCustomised', count: ids.length });
  }, [contactsOf, dispatch, offerUndo]);

  /**
   * The customised supports, selected: outside Support Edit Mode it enters the mode first. The mode
   * edits one object, so with none on the active object it makes the first selected object (in
   * list order) that has some active, and says how many sit on the others.
   */
  const selectCustomised = useCallback(() => {
    const current = sceneRef.current;
    const customisedOf = (unit: PrintUnit) => customisedAmong(unit.contactSettings, contactsOf(unit).map((contact) => contact.id));
    let unit = current.units.find((candidate) => candidate.id === current.activeUnitId);
    if (!unit) return;
    let ids = customisedOf(unit);
    let others = 0;
    let change: SceneCommand | undefined;
    if (ids.length === 0 && onBench(sessionRef.current)) {
      const withSome = current.units.filter((candidate) => current.selectedUnitIds.includes(candidate.id)).map((candidate) => ({ candidate, found: customisedOf(candidate) })).filter(({ found }) => found.length > 0);
      if (withSome.length === 0) return;
      const [first, ...rest] = withSome;
      unit = first!.candidate;
      ids = first!.found;
      others = rest.reduce((sum, { found }) => sum + found.length, 0);
      change = { type: 'selection/set', unitIds: current.selectedUnitIds, activeUnitId: unit.id };
      dispatch(change);
      // The session follows the scene in an effect; step it now so the mode can start on this object.
      send({ type: 'activeUnitChanged', id: unit.id, heavy: meshTier(triangleCount(unit), RUNTIME) === 'heavy' ? triangleCount(unit) : undefined });
    }
    if (onBench(sessionRef.current)) send({ type: 'enterEdit' });
    // Undo inside the mode stops at the scene it began with: the one with this object active.
    if (change) undoFloor.current = reduceScene(historyRef.current.present, change);
    if (!editsSupports(sessionRef.current)) return;
    send({ type: 'restoreSelection', ids });
    if (unit.id !== current.activeUnitId) {
      const vars = { n: ids.length, m: others, object: unit.name };
      setStatus(others > 0 ? '1 customised support selected on {object}. {m} more on other objects.' : '1 customised support selected on {object}.', vars, others > 0 ? '{n} customised supports selected on {object}. {m} more on other objects.' : '{n} customised supports selected on {object}.');
    } else setStatus('Selected 1 customised support.', { n: ids.length }, 'Selected {n} customised supports.');
  }, [contactsOf, dispatch, send, setStatus]);

  /*
   * WHICH FILES WERE WRITTEN TO AN STL, AS THEY WERE (Fable's P5b, UX sweep). Kept by OBJECT: a unit is replaced on
   * every change, so "the card's unit is the one exported" is exactly "not changed since" - and the chip drops
   * by itself on the first edit. It never clears "Not saved": an STL is not a project.
   */
  const [exportedUnits, setExportedUnits] = useState<ReadonlyMap<string, PrintUnit>>(new Map());
  const onWritten = useCallback((units: readonly PrintUnit[]) => setExportedUnits((current) => {
    const next = new Map(current);
    for (const unit of units) next.set(unit.id, unit);
    return next;
  }), []);
  const { exporting, runExport } = useExport({ sceneRef, builtRef, exporter, dentureExport: denture.supports.exportFiles, runCheck, setStatus, setStatusMessage, onWritten });
  const { onSupportsCommand } = useSupportsStep({ session: sessionRef, scene: sceneRef, dispatch, send, setStatus, requestView, setDoneHint, runExport });

  // ---- Commands and keyboard -----------------------------------------------------------
  // Buttons and keys run registry commands (editing/commands); the key rules live in editing/keys.
  // The aliases (Done, the viewport Edit supports) run the command the registry says they run.
  /*
   * BACK AT STEP 1 STEPS OUT TO THE CASE, not out of the session (E1b) - see `dental.back` below for why. Step 1 is the
   * print angle on a denture and Rim on an aligner (round 39), and an ask about a drawing ends here too, so it is one
   * function. A leftover rim drawing is cleared on the way out: the next visit opens on the rim in force, never on it.
   * `line` is what the deck says first; the drawing ask gives one, so a discard is never silent (UX sweep N1).
   */
  const leaveDentalToFiles = useCallback((line?: Message) => {
    const unitId = sessionRef.current.dentalUnitId;
    if (unitId && sceneRef.current.units.find((candidate) => candidate.id === unitId)?.rimDraft) dispatch({ type: 'rim/clear', unitId });
    if (line) leftStatus.current = line;
    dentalFlow.invalidate();
    denture.orient.invalidate();
    setBackAsk(false);
    setRimBackAsk(false);
    send({ type: 'backDental' });
    // The session ends here too (UX sweep D1/D2): a live dental mode under the deck refused drops and Open project
    // and drew the header Exit, which acted on a file no longer on screen. `exit` keeps the finished list.
    send({ type: 'exit' });
    setStartScreen(sceneRef.current.units.length > 0 ? 'items' : 'drop');
  }, [dentalFlow.invalidate, denture.orient.invalidate, dispatch, send]);
  const runCommand = useCallback((id: CommandId) => {
    switch (id) {
      case 'history.undo': return void undo();
      case 'history.redo': return dispatchHistory({ type: 'redo' });
      // `view.models` (Hide models) left the app in f716eb4: geocore still lists the command, nothing here offers it.
      case 'view.models': return undefined;
      case 'view.wireframe': return setWireframe((value) => !value);
      case 'objects.delete': return deleteUnits();
      case 'transform.select': return setGizmoMode('none');
      case 'transform.move': return setGizmoMode('translate');
      case 'transform.rotate': return setGizmoMode('rotate');
      case 'supports.generate': return generate();
      /*
       * "Aligner Support Production", so it starts an ALIGNER run. It used to open the in-flow type
       * card, which is gone (design doc §10, E1): detection takes the profile as an argument, so the
       * purpose has to be known before Step 1 rather than asked inside it. The batch's profile is
       * kept when the operator chose one and it is not a denture - this button's own label rules a
       * denture out - and otherwise the default aligner profile stands in.
       */
      case 'supports.dentalAuto':
        return send({ type: 'startDental', profile: (() => {
          // The SELECTED model's own answer, since the purpose is per file. This button's label
          // rules a denture out, so a denture answer falls back to the default aligner profile.
          // RESOLVED, not this sitting's answers: a reopened unit built with a saved type has no answer here, and
          // starting it under the default rewrote its work with no question (Fable, 2026-11-23).
          const own = activeUnit ? resolvedPurposes.get(activeUnit.id) : undefined;
          return own && !isDentureJob(own) ? own : appDefaultProfile('aligner');
        })() });
      case 'dental.useDetected': return orientRef.current.useDetected();
      case 'denture.resolveAll': {
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
        const entry = unit ? builtRef.current.get(unit.id) : undefined;
        // Resolving denture spots needs the build's own `unresolved` list, which a released build
        // does not carry: there is nothing to resolve on a unit that is already finished.
        return unit && entry?.unit === unit && hasGeometry(entry.mesh)
          ? denture.supports.resolveAll(unit.id, entry.mesh.unresolved ?? [])
          : undefined;
      }
      case 'dental.next': return orientRef.current.next();
      case 'dental.generate': {
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
        if (!unit || sessionRef.current.mode !== 'dental' || sessionRef.current.dentalStage !== 'area') return;
        /*
         * EDIT'S AREA DETOUR: Done rebuilds ONLY WHEN SOMETHING CHANGED (Fable and Codex, round 1 Q3). Unchanged, it
         * goes back to Edit with the supports and hand edits exactly as they were; changed, the placement below
         * replaces the supports in one step, and only when the reviewed area has tips to place.
         */
        if (sessionRef.current.dentalEditing && detourStart.current && !fileChangedSince(detourStart.current)) {
          detourStart.current = undefined;
          send({ type: 'acceptDentalArea' });
          return setStatus('The support area is unchanged. The supports stay as they were.');
        }
        const reviewed = currentDentalPreview(unit, dentalPreview);
        if (!reviewed || reviewed.result.points.length === 0) return setStatus('No safe dental tips are ready. Review the marked area.');
        if (!generateDental(reviewed)) return setStatus('The model changed while dental tips were reviewed. Wait for the new preview.');
        // The rebuild landed: only now is a detour's Cancel snapshot spent (Codex review R1 - a refused Done kept it).
        detourStart.current = undefined;
        // The label starts as X (the field's default) and is stored with the aligner's settings.
        dispatch({ type: 'batch', commands: dentalLabelCommands(unit) });
        send({ type: 'acceptDentalArea' });
        // Step 3's panel covers the right of the viewport: the aligner is framed in what is left.
        return requestView('fit', stepPanelInset({ mode: 'dental', dentalStage: 'review' }));
      }
      case 'dental.back': {
        /*
         * Going back from Step 3 costs the hand work, and the BUILD only for a job whose Back really
         * reaches the orient step - which an aligner's does not (`backEntersOrient`). Ask first.
         */
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
        /*
         * CANCEL IN A DETOUR OF EDIT (its area, its rim) puts the file back as it was when the detour began - one
         * restore, not a walk through Undo - and returns to the Edit screen (the reducer sends it there). It must come
         * before the branches below, which would re-run detection for a Step 1 this detour never left.
         */
        if (sessionRef.current.dentalEditing && (sessionRef.current.dentalStage === 'area' || sessionRef.current.dentalStage === 'rim')) {
          const start = detourStart.current;
          detourStart.current = undefined;
          putBack(start);
          send({ type: 'backDental' });
          return setStatus('Back to Edit. Nothing changed.');
        }
        if (sessionRef.current.dentalStage === 'review' && backLosesWork(unit, sessionRef.current.dentalProfile)) return setBackAsk(true);
        /*
         * BACK OUT OF STEP 2 NEEDS A STEP 1 TO GO BACK TO, and a card opened straight at Step 3
         * (`openDentalSupports`, the auto-gen door) has no proposal: Step 1 would come up saying
         * "No aligner opening was found. Press Draw the rim" about a model the detector read
         * perfectly, with the area preview and Use detected dead beside it. Detecting again costs
         * seconds and is the only honest way to arrive at that screen.
         *
         * NOT FOR A HAND-DRAWN RIM, and the first version of this got that wrong: a drawn rim has no
         * proposal EITHER - rim define mode cleared it, and Done stores a manual-area policy - so
         * keying on "no proposal" alone re-ran detection over the operator's own loop and Step 1
         * came back with no way into the drawing at all. Walk `u5k` caught it. `keepsManualArea` is
         * the question "is this area the operator's own", and it is the one that separates the two.
         */
        const drawnByHand = unit !== undefined && keepsManualArea(unit, sessionRef.current.dentalProfile);
        if (sessionRef.current.dentalStage === 'area' && !sessionRef.current.dentalProposal && unit && !drawnByHand) {
          send({ type: 'backDental' });
          return startDentalAligner(unit);
        }
        /*
         * BACK AT STEP 1 STEPS OUT TO THE CASE, not out of the session (E1b). It used to send `exit`
         * and show the Drop page, which discarded `dentalFinished` - so with a case of eight, going
         * back from the second item lost the first one's finished mark. Now the session stays and the
         * Items page comes up over it, which is the first time a LIVE dental session and a start
         * screen are on screen together.
         *
         * What that costs, stated rather than assumed: the workspace unmounts with the start screen,
         * and the only `<Canvas>` is inside it, so the renderer is disposed and the models re-upload
         * when a row is opened. That is the same cost the workspace already pays on every mount, and
         * nothing the SESSION holds lives in the canvas. The jobs do not survive, and must not: both
         * flows are invalidated right here, because the orientation being computed belongs to the unit
         * the operator is walking away from.
         *
         * `startItem` already re-enters without exiting, so the way back needed no change.
         *
         * An EMPTY plate goes to Drop instead: Items with no rows is a page about a case that does not
         * exist yet, and its own Back would be the only thing on it.
         */
        /*
         * BACK ON AN ALIGNER'S PRINT ANGLE OPENS RIM, its Step 1 (round 39) - the step before it, as the title "2 / 4"
         * says. Only once Step 1 stands ready (the rim key's own condition); while detecting, Back still leaves. A
         * denture has no rim step, so its print angle is still Step 1 and Back still goes to the files.
         */
        const atRimStep = isRimStep({ mode: 'dental', dentalStage: sessionRef.current.dentalStage, dentalEditing: sessionRef.current.dentalEditing, dentalKind: wordKindOf(sessionRef.current.dentalProfile) });
        if (sessionRef.current.dentalStage === 'aligner' && sessionRef.current.dentalAligner === 'ready' && !isDentureJob(sessionRef.current.dentalProfile)) return runCommand('dental.rim.enter');
        // Rim as Step 1 goes to the files, asking first when the operator's own drawing would go with it.
        if (atRimStep && unit?.rimDraft && !unit.rimDraftSeeded) return setRimBackAsk(true);
        if (sessionRef.current.dentalStage === 'aligner' || atRimStep) return leaveDentalToFiles();
        /*
         * CANCEL IN EDIT RIM DISCARDS THE DRAWING. It used to keep it, drawn on Step 1 beside the rim in force and
         * re-offered on the way back in - the second rim the owner met on screen (2026-11-28). The rim in force is
         * untouched either way; only the unfinished drawing goes, as a Cancel says.
         */
        if (sessionRef.current.dentalStage === 'rim' && unit?.rimDraft) dispatch({ type: 'rim/clear', unitId: unit.id });
        return send({ type: 'backDental' });
      }
      case 'dental.edit.area':
        detourStart.current = historyRef.current.present;
        return send({ type: 'editDentalArea' });
      case 'dental.edit.angle': return setAngleAsk(true);
      case 'dental.editDone': {
        /*
         * DONE IS THE SIGN-OFF, so it takes the card off "review needed" as OK and Export do (UX sweep D1; Fable and
         * Codex both A). HERE, NOT IN `keepEdit`: the x and a Discard with nothing changed reach `keepEdit` too, and
         * neither says "I have been through it". Only with the review ready, as OK is gated; the reducer adds it only
         * at stage `review`, so Done from an area or rim detour marks nothing - accepted, written in the register.
         */
        const unitId = sessionRef.current.dentalUnitId;
        if (unitId && ui.dentalReviewReady) send({ type: 'exportedDental', unitId });
        return keepEdit();
      }
      // Asks only when there is something to lose; with nothing changed it is the same as Done.
      case 'dental.editDiscard': return editChanged() ? setDiscardAsk(true) : keepEdit();
      // Step 3's way out lives in Step 3's folder (`src/dental/supports/useSupportsStep.ts`).
      case 'dental.finish': case 'dental.addAnother': case 'dental.export': return onSupportsCommand(id);
      case 'mode.edit': {
        send({ type: 'enterEdit' });
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sceneRef.current.activeUnitId);
        if (sessionRef.current.mode === 'edit' && unit && !unit.supports) setStatus('No supports on {name} yet. Click the model to add one, or press Generate in the bar.', { name: unit.name });
        return;
      }
      case 'edit.generate': return generate(sceneRef.current.activeUnitId ? [sceneRef.current.activeUnitId] : undefined);
      case 'mode.zones': return send({ type: 'enterZones' });
      case 'mode.exit': return send({ type: 'exit' });
      // `setDentalTool`, not `setTool`: a dental step opens with no tool in hand, and choosing one ARMS it.
      case 'dental.tool.paint': case 'dental.tool.erase': case 'dental.tool.add': case 'dental.tool.select': return onAreaCommand(id);
      // Rim define mode. Place and Adjust only change what the next drag means; the drawing itself is
      // scene state, so Close and Clear go through scene commands and the ordinary history undoes them.
      /*
       * The way back in. A drawing already on the unit is left alone - that is what coming back is
       * for - but an aligner whose rim was DETECTED has none, so it is seeded with detection's own
       * loop (`seedRimDraft`). Without that, "Redraw the rim" would throw away a working rim and
       * hand back an empty model, which is a different and much worse offer than correcting one.
       *
       * THE WAY BACK IS CANCEL, NOT UNDO, and this comment said the opposite until walk `u9c` proved
       * it wrong. The history is scoped to the mode ("Nothing to undo here: leave the mode to undo
       * earlier steps"), and the seed goes in as the mode opens, so Ctrl+Z inside rim define mode
       * does not reach it. Cancel does, and leaves the detected rim exactly as it was - which is the
       * property that actually matters, and the one `u9c` now asserts.
       */
      // A denture's case flip (C2): one undo step; the changed flip scans the print angles again (useDentureRim).
      case 'dental.denture.flipFront':
      case 'dental.denture.flipTeeth': {
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.dentalUnitId);
        if (!unit) return;
        dispatch({ type: 'dentureFlip/set', unitId: unit.id, flip: toggledFlip(unit.dentureFlip, id === 'dental.denture.flipFront' ? 'front' : 'teeth') });
        return setStatus('Sides turned for this scan. Checking the print angles again…');
      }
      case 'dental.rim.enter': {
        // From the Edit screen this is a detour: remember the file as it is, for the detour's Cancel.
        if (sessionRef.current.dentalEditing && sessionRef.current.dentalStage === 'review') detourStart.current = historyRef.current.present;
        // A denture seeds from the engine's detected rim, which is not on the unit (step 10).
        if (isDentureJob(sessionRef.current.dentalProfile)) return denture.rim.enter();
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.dentalUnitId);
        if (!unit) return;
        /*
         * EDIT RIM OPENS ON THE RIM IN FORCE, AND ON NOTHING ELSE (owner, 2026-11-28: "it should not add some sort of
         * rim randomly, and it confuses because the original auto detected rim stays and new edit rim auto add sth a
         * small in the middle"; docs/EDIT-WORKFLOW-PLAN.md section 7, R5). Three facts decide it:
         *
         * - NO LEFTOVER DRAWING. Cancel now discards the drawing (`dental.back`), and anything still here from before
         *   that is cleared, so an old trace can never come back beside the rim in force.
         * - THE OPERATOR'S OWN DRAWN RIM is the seed when there is one (`keepsManualArea`): its points are their own
         *   loop, resampled. NOT keyed on `boundaryKind` - the engine marks a drawn rim `projection-fallback` too when
         *   the side is unsure (walk u5k2 caught that guard emptying the reopen). What stacked nineteen handles in one
         *   spot was a DETECTED fallback rim, and detected rims are never seeded now (next point).
         * - A DETECTED AREA IS SHOWN, NOT SEEDED. Its edge is the region's outline, which no drawn rim can reproduce:
         *   Done on any drawing replaces the area with an empty paint-only one (measured,
         *   `src/dental/rim/seedFromContour.real.test.ts`). So the mode opens on the outline, and drawing by hand is
         *   the explicit `dental.rim.drawByHand`.
         */
        if (unit.rimDraft) dispatch({ type: 'rim/clear', unitId: unit.id });
        const profile = sessionRef.current.dentalProfile;
        const own = keepsManualArea(unit, profile) ? unit.dental?.rim : undefined;
        const seeded = own ? seedRimDraft(own) : undefined;
        if (seeded) {
          dispatch({ type: 'rim/set', unitId: unit.id, path: seeded, seeded: true });
          return send({ type: 'dentalRimReopen', rimCase: 'edit' });
        }
        const detected = !keepsManualArea(unit, profile) && (Boolean(sessionRef.current.dentalProposal) || unit.dental !== undefined);
        return send({ type: 'dentalRimReopen', rimCase: detected ? 'detected' : 'none-found' });
      }
      case 'dental.rim.drawByHand': {
        const unitId = sessionRef.current.dentalUnitId;
        if (unitId && sceneRef.current.units.find((candidate) => candidate.id === unitId)?.rimDraft) dispatch({ type: 'rim/clear', unitId });
        send({ type: 'setDentalRimByHand', byHand: true });
        // Rim as Step 1 goes on with Next, the Edit detour with Done: the line names the key on screen (cia MD-09).
        return setStatus(isRimStep({ mode: 'dental', dentalStage: sessionRef.current.dentalStage, dentalEditing: sessionRef.current.dentalEditing, dentalKind: wordKindOf(sessionRef.current.dentalProfile) })
          ? 'Place points along the rim, close the loop, then press Next. Next replaces the detected support area.'
          : 'Place points along the rim, close the loop, then press Done. Done replaces the detected support area.');
      }
      case 'dental.rim.detect': return detectRimAgain();
      // Edit rim's own keys are pressed in Edit rim's folder (`src/dental/rim/useRimDrawing.ts` `onRimCommand`).
      case 'dental.rim.done': {
        // Next on Rim, Step 1, with nothing of the operator's drawn: go on with the rim in force, nothing rebuilt (round 39).
        const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.dentalUnitId);
        const drawn = Boolean(unit?.rimDraft && !unit.rimDraftSeeded);
        if (!rimStepKeeps({ mode: 'dental', dentalStage: sessionRef.current.dentalStage, dentalEditing: sessionRef.current.dentalEditing, dentalKind: wordKindOf(sessionRef.current.dentalProfile), dentalRimDrawn: drawn, dentalRimCase: sessionRef.current.dentalRimCase })) return onRimCommand(id);
        if (unit?.rimDraft) dispatch({ type: 'rim/clear', unitId: unit.id });
        return send({ type: 'backDental' });
      }
      case 'dental.rim.snap': case 'dental.rim.close': case 'dental.rim.deletePoint': case 'dental.rim.clear':
        return onRimCommand(id);
      case 'edit.add': return send({ type: 'setAddAction', action: 'add' });
      case 'edit.remove': return send({ type: 'setAddAction', action: 'remove' });
      case 'edit.dragSelect': return send({ type: 'setBrushMode', mode: 'select' });
      case 'edit.dragUnselect': return send({ type: 'setBrushMode', mode: 'unselect' });
      case 'setting.clickReach': return; // a field: set through its input
      case 'edit.clearSelection': return clearSelection();
      case 'edit.deleteSelection': return deleteSelected();
      case 'shape.reset': return resetSelected();
      case 'shape.selectCustomised': return selectCustomised();
      case 'objects.selectAll': return dispatch({ type: 'selection/set', unitIds: sceneRef.current.units.map((unit) => unit.id), ...(sceneRef.current.units[0] ? { activeUnitId: sceneRef.current.activeUnitId ?? sceneRef.current.units[0].id } : {}) });
      case 'supports.clearManual': return clearManual();
      case 'supports.remove': return removeSupports();
      case 'check.run': return checkSupports();
      case 'project.open': return chooseProject();
      case 'project.save': return void saveProject();
      case 'view.fit': return requestView('fit', stepPanelInset(sessionRef.current));
      case 'view.bottom': return requestView('bottom');
      case 'zones.clearAll': return clearActiveZones();
      /*
       * STEP 3'S OWN EXPORT: the aligner and its supports, one file, and the step stays up (FLOW_END).
       *
       * IT MARKS THE ALIGNER FINISHED FIRST, and that is not bookkeeping tidiness - it is the whole
       * reason this case is more than one line. `exitCommands` (dental/flow.ts) removes the supports
       * and the dental policy of any unit NOT in `dentalFinished`, and OK was the only thing that
       * ever added one. With OK gone, Export wrote the file and then Exit stripped the plate of what
       * had just been written. A review caught it; no walk check did, because none of them pressed
       * Exit after Export - the handover, not the step.
       *
       * Session event only, before the export, deliberately: it changes no unit, so the build the
       * export is about to read stays valid. Marking it finished by ARRANGING the plate instead
       * would move the unit, drop its build, and make `runExport` refuse the export as stale.
       */
      case 'export.active-printable': case 'export.active-supports': case 'export.separate-printable': case 'export.separate-supports': case 'export.whole-printable': return void runExport(exportKindOf(id));
    }
  }, [checkSupports, chooseProject, saveProject, clearActiveZones, clearManual, clearSelection, deleteSelected, deleteUnits, dentalPreview, dispatch, generate, generateDental, leaveDentalToFiles, onAreaCommand, onRimCommand, onSupportsCommand, removeSupports, requestView, resetSelected, runExport, selectCustomised, send, setStatus, undo]);

  /** A start screen was reached. Back goes one step and removes nothing: the loaded aligner stays on the plate. */
  const [startKind, setStartKind] = useState<WordKind>('aligner');
  const goStart = (next: ChooserScreen, kind: WordKind = 'aligner') => { setStartKind(kind); setStartScreen(next); };
  /**
   * Begin the dental flow on one item of the Items page. THE ORDER IS THE WHOLE SUBTLETY, and
   * `src/items/nextItem.ts` records why:
   *
   *  1. the scene must point at this unit FIRST — `startAligner`'s staleness check reads
   *     `sceneRef.current.activeUnitId` and abandons the orient job if it is not the unit it was given;
   *  2. then the session has to be in stage `aligner`, because `dentalLoading` is a no-op outside it.
   *     From `review` that is `addAnotherDental`, which preserves `dentalFinished`; on the first item
   *     the session is still `off`, so `startDental` opens the flow — and resetting `dentalFinished`
   *     is correct there, since nothing has been finished yet.
   */
  const startItem = (unit: PrintUnit, tool?: ToolId) => {
    // An open forgets a stage door still waiting from an earlier one (UX sweep D5): left unpressed, it fired on the next
    // ordinary open of that card. `openStage` sets its own door after calling this, so a stage open keeps it.
    setStageAfter(undefined);
    /*
     * NO SYNCHRONOUS GUARD HERE, AND THE REASON IS WORTH MORE THAN THE GUARD WAS.
     *
     * Remove and Start reach one unit in a single tick easily: both controls are on screen, both
     * aimed at the row the rail shows, and `onStart` closes over a unit OBJECT rather than a live
     * lookup. The obvious guard - look the unit up in `sceneRef.current` and refuse if it has gone -
     * was written here first and **it cannot fire**. `sceneRef.current` is updated on RENDER, and
     * the render has not happened when the second click of the same tick runs, so the removed unit
     * is still in it. (`useImportFiles` carries the same warning about the same ref; I read it and
     * made the mistake anyway, which is why it is restated at the second site.) A guard that can
     * never fire is a dead control wearing safety's clothes, so it is gone rather than kept.
     *
     * What actually holds this is the invariant effect further down ("the flow cannot be open on a
     * unit that is not on the plate"), which runs on RENDERED state where the scene is current - and
     * which recovers from every way a unit can leave under the flow, not just from this race.
     */
    dispatch({ type: 'selection/set', unitIds: [unit.id], activeUnitId: unit.id });
    const live = sessionRef.current;
    /*
     * THE PRESSED TOOL, FOR THE ROWS THE DETECTOR FLAGGED (increment E4).
     *
     * `rimPressed` is true only when the operator pressed RIM on a row whose batch detection came
     * back `no-rim` - the deck's own "No rim found. Open it and use Edit rim." Opening that row at Step 1
     * re-ran `dentalOrient` to be told what the row already said, and only then handed over to
     * drawing. Any other tool, and any row the detector did not flag, keeps today's behaviour: the
     * model opens at the start of its flow. Whether a rim that WAS detected may be redrawn is the
     * owner's call and is not decided here.
     */
    // The row's OWN type decides, never the last row's (rowPurpose `profileToOpen`; Fable's audit, 2026-11-23).
    const profile = profileToOpen(unit.id, resolvedPurposes, live.dentalProfile, appDefaultProfile('aligner'));
    const rimPressed = tool === 'rim' && batchDetected.get(unit.id)?.kind === 'no-rim' && !isDentureJob(profile);
    /*
     * ONE PATH IN, WHATEVER THE SESSION WAS DOING. This used to fork on `mode !== 'dental'`, and the
     * dental half could only cope with a session parked at Step 1:
     *   - from Step 3 it sent `addAnotherDental`, which marked the unit being WALKED AWAY FROM as
     *     finished, with no readiness check - the deck bypasses the command's own `enabled` guard;
     *   - from Step 2 or rim define mode it sent nothing, and `dentalLoading` is a no-op outside
     *     stage `aligner`, so the row just opened inherited the previous row's stage and unit id.
     * Neither was reachable until a door to the deck existed at those stages, and the first version
     * of `nav-files` opened both in one line - so it was gated to Step 1 as scaffolding.
     *
     * The fix is to stop forking. `exit` only sets the mode to `off` (it is `withMode`; the
     * destructive part lives in the COMMAND, not the event), and `startDental` with `resume` opens
     * the flow fresh at Step 1 on this unit while keeping what the session should keep. That is
     * exactly what the non-dental half already did, so the two halves were one path wearing two
     * coats. With re-entry safe at every stage, the `nav-files` gate comes off.
     */
    setStartScreen(null);
    /*
     * THIS CARD'S RUN STOPS BEFORE THE FLOW OPENS - and only this card's. The pipeline checks
     * `live()` after every await, and that asks whether the UNIT is still there, not whether the
     * operator is now editing it; opening a card mid-run and turning the model would otherwise let
     * the run land tips for the pose it started from.
     *
     * It used to cancel the WHOLE queue, so looking at one finished model part way through a case of
     * thirty emptied it and the rest came back looking as though they had never been pressed.
     */
    autoGen.cancelIfRunning(unit.id);
    send({ type: 'exit' });
    send({ type: 'startDental', profile, resume: true });
    /*
     * A MODEL THAT ALREADY HAS ITS SUPPORTS OPENS AT STEP 3, which is owner's ruling 2 and the only
     * door that does not destroy what it was pressed to show: Step 1 is the ORIENT step, and since
     * 2026-11-18 entering a re-orient deletes the supports already built. So a card the deck's
     * Auto-gen finished - or one reopened from a saved project with its supports in it - goes
     * straight to the step where supports are edited.
     *
     * THE RUN'S BAD NEWS TRAVELS WITH IT. A walked model gets the print-angle notices from
     * `acceptDentalOrientation`; this path has to carry them itself, or an auto-gen whose angle
     * check held nothing would open a Step 3 that looks clean. `autoGen.finished` is this sitting's
     * run, so a model reopened from a saved file carries none - which is honest: nothing recorded
     * what its angle check said when it was built.
     */
    /*
     * ANY ACCEPTED POLICY, not only a two-contour one: a PAINTED area is a `legacy` policy, and
     * testing for two-contour sent such a card through Step 1, which re-orients and deletes its
     * supports. Open question for the owner, written down rather than assumed: `reviewStructure`
     * below still requires two-contour for an aligner, so whether a painted-area card can render
     * Step 3 at all is unconfirmed - but Step 3 with a thin panel beats Step 1 with no supports.
     */
    if (opensAtSupports(unit, profile)) {
      const run = autoGen.finished(unit.id);
      const notices: DentalNotice[] = [
        ...(run?.angleMovedDeg === undefined ? [] : [{ kind: 'angle-moved' as const, deg: run.angleMovedDeg }]),
        ...(run?.angleCheck === 'none-held' ? [{ kind: 'angle-none-held' as const }] : []),
        ...(run?.angleCheck === 'failed' ? [{ kind: 'angle-check-failed' as const }] : []),
      ];
      send({ type: 'openDentalSupports', unitId: unit.id, ...(notices.length > 0 ? { notices } : {}) });
      return requestView('bottom', stepPanelInset({ mode: 'dental', dentalStage: 'review' }));
    }
    // A file left at Step 2 with Step 2 work goes back to Step 2: Step 1 would re-orient and clear it (UX sweep D3).
    if (!rimPressed && opensAtArea(unit, profile)) {
      send({ type: 'openDentalArea', unitId: unit.id });
      return requestView('fit', stepPanelInset({ mode: 'dental', dentalStage: 'area' }));
    }
    return rimPressed ? dentalFlow.startRimDrawing(unit) : startDentalAligner(unit);
  };
  /**
   * EDIT'S "CHANGE PRINT ANGLE", once confirmed: the supports, hand edits and dental settings go (one step, the same
   * commands Exit runs) and the file opens again through the ordinary door - which, with no supports left, is
   * Prepare at Step 1. A new angle changes every support, so there is nothing to keep (docs/EDIT-WORKFLOW-PLAN.md, Q3).
   */
  /*
   * A CARD'S STAGE MARK, PRESSED (round 19). `stageDoor` decides; this only carries it out. A door that needs a second
   * press - Edit's Change print angle (which asks before deleting supports), its area detour, or Step 2's Back - is
   * remembered and pressed by the effect below once the flow is standing where that key lives, because the open is a
   * reducer event and the key's command reads the session the next render brings.
   */
  const [stageAfter, setStageAfter] = useState<{ readonly unitId: string; readonly command: CommandId; readonly at: 'review' | 'area' | 'aligner'; readonly next?: DoorPress }>();
  const openStage = (unit: PrintUnit, stage: Stage) => {
    // An Any model card has no dental steps: every mark opens the plain editor on it (round 23).
    if (unit.anyModel) { dispatch({ type: 'selection/set', unitIds: [unit.id], activeUnitId: unit.id }); return closeStart(); }
    const profile = profileToOpen(unit.id, resolvedPurposes, sessionRef.current.dentalProfile, appDefaultProfile('aligner'));
    const door = stageDoor(stage, {
      built: opensAtSupports(unit, profile),
      areaHeld: opensAtArea(unit, profile),
      noRim: batchDetected.get(unit.id)?.kind === 'no-rim' && !isDentureJob(profile),
    });
    if (door.open === 'rim') return startItem(unit, 'rim');
    startItem(unit);
    if ('then' in door) setStageAfter({ unitId: unit.id, ...door.then });
  };
  useEffect(() => {
    if (!stageAfter || session.dentalUnitId !== stageAfter.unitId || session.dentalStage !== stageAfter.at) return;
    // Step 1 (`aligner`) is entered loading; its Edit rim key acts only once the aligner is read and oriented.
    if (stageAfter.at === 'aligner' && session.dentalAligner !== 'ready') return;
    // A two-press door (Rim from Step 2: Back, then Edit rim) waits again for the place its second key lives.
    setStageAfter(stageAfter.next && { unitId: stageAfter.unitId, ...stageAfter.next });
    runCommand(stageAfter.command);
  }, [stageAfter, session.dentalUnitId, session.dentalStage, session.dentalAligner, runCommand]);
  /*
   * A CARD'S OWN EXPORT (owner, 2026-11-30: "why no individual export button for each card"). One model is the
   * existing "active object with model" export, so the card makes its model the active one and the export runs once the
   * scene says so - `runExport` reads the scene ref, which is a render behind a dispatch (the trap `startItem` records).
   */
  const [exportAfter, setExportAfter] = useState<string>();
  const exportCard = (unit: PrintUnit) => {
    dispatch({ type: 'selection/set', unitIds: [unit.id], activeUnitId: unit.id });
    setExportAfter(unit.id);
  };
  useEffect(() => {
    if (exportAfter === undefined || scene.activeUnitId !== exportAfter) return;
    setExportAfter(undefined);
    void runExport('active-printable');
  }, [exportAfter, scene.activeUnitId, runExport]);
  /*
   * AN ANY MODEL CARD'S AUTO-GEN GENERATES AFTER THE RENDER THAT SHOWS THE TURN, the way the card's export does: called
   * straight from Lay flat's answer, `generate` read the scene ref a render behind, placed on the old pose, saw the turn
   * and placed again under a "rotated while" line (review 2026-12-01). The state update and the turn land in one render.
   */
  const [generateAfter, setGenerateAfter] = useState<string>();
  useEffect(() => {
    if (generateAfter === undefined) return;
    setGenerateAfter(undefined);
    // Only if the card is STILL Any model, and its run was not cancelled: a type picked while the lay-flat job ran must
    // not get generic supports.
    if (anyRunsRef.current.get(generateAfter) !== 0 || !scene.units.find((unit) => unit.id === generateAfter)?.anyModel) {
      setAnyRun(generateAfter, undefined);
      return;
    }
    // Step 1 is set in the SAME flush as `generate` raises `generating`, so the effect below never sees one without the other.
    setAnyRun(generateAfter, 1);
    generate([generateAfter]);
  }, [generateAfter, scene.units, generate, setAnyRun]);
  // Placing ends when no placement is running (landed, failed or refused): the card's run is over.
  useEffect(() => {
    if (generating) return;
    for (const [unitId, step] of anyRunsRef.current) if (step === 1) setAnyRun(unitId, undefined);
  }, [generating, anyRuns, setAnyRun]);
  /** The card's Cancel: stop the step it is on. A turn already made stays (one Undo), like a dental card's (useAutoGen.ts). */
  const cancelAnyRun = useCallback((unitId: string) => {
    const step = anyRunsRef.current.get(unitId);
    if (step === undefined) return;
    setAnyRun(unitId, undefined);
    if (step === 0) analysis().cancel(`flat-base:${unitId}`);
    else {
      invalidatePlacements([unitId]);
      analysis().cancel(`place:${unitId}`);
    }
    const name = sceneRef.current.units.find((unit) => unit.id === unitId)?.name ?? '';
    setStatusMessage({ key: '{label}: cancelled. Supports unchanged.', vars: { label: name } });
  }, [analysis, invalidatePlacements, sceneRef, setAnyRun, setStatusMessage]);
  cancelAnyRunRef.current = cancelAnyRun;
  const changeAngle = () => {
    setAngleAsk(false);
    const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.dentalUnitId);
    if (!unit) return;
    // A regenerate still queued from a setting changed a moment ago would land supports on the file now back at Step 1:
    // the same guard as `removeFileSupports` and `discardEdit` (review 2026-12-01).
    invalidatePlacements([unit.id]);
    dispatch({ type: 'batch', commands: exitCommands(unit) });
    // `sceneRef` catches up only on render, so the door is handed the unit as the batch leaves it - no supports, no
    // policy - or `opensAtSupports` would read the old supports and reopen Edit.
    const { supports: _removed, dental: _cleared, ...unbuilt } = unit;
    startItem(unbuilt);
  };
  /*
   * A RAIL PRESS, from the deck: it opens the MODEL, at the start of its flow.
   *
   * There WAS a `toolEntry` module here that walked `backDental` to the pressed tool, and it is
   * deleted rather than fixed. Three independent reasons, all found by review after it shipped:
   *   - It was unreachable. The rail lives on the deck, the deck renders only while
   *     `startScreen === 'items'`, and every route to a start screen sends `exit` first - so
   *     `mode === 'dental'` and the deck on screen cannot both be true. The branch never ran.
   *   - It hard-coded the aligner stage spine. A denture skips `area` (`stageBeforeSupports`), so
   *     one press too many would have thrown the operator onto the type screen with `dentalUnitId`
   *     cleared and an orient job still live.
   *   - It bypassed a guard it claimed to respect. Back out of Step 3 asks for confirmation and
   *     discards hand work (`dental/flow.ts`), and that guard lives in the COMMAND handler, not the
   *     reducer - so sending `backDental` straight at the reducer skipped both.
   * Per-tool entry belongs with the workspace, where the rail is on screen during the flow and the
   * press can go through the same command the operator's own Back does.
   */
  // The footer says what each start screen asks for (the file step in the job kind's words).
  useEffect(() => {
    if (startScreen === null) return;
    // A line the way out left (Done, Discard changes, the step card's x) is what the deck shows first: it is the only
    // place that says what happened to the work, and the hint would bury it the moment the deck opened.
    const left = leftStatus.current;
    leftStatus.current = undefined;
    setStatusMessage(left ?? { key: startScreen === 'file' ? fileStepText(startKind).status : START_HINT[startScreen] });
  }, [startScreen, startKind]);
  /*
   * THE FLOW CANNOT BE OPEN ON A UNIT THAT IS NOT ON THE PLATE (gap register W-09, walk `q6`).
   *
   * WHAT THE FAULT LOOKED LIKE. Remove and Start on one row in one tick: the removal and the flow
   * entry both go through, and then every downstream guard works exactly as written and still leaves
   * the operator somewhere no screen describes. The selection reducer drops an id the scene has not
   * got, so `activeUnitId` is empty; `startAligner` abandons its orient job because the active unit
   * is not the one it was handed; `setStartScreen(null)` had already shut the deck; and the gesture
   * that draws the dental bar needs an active unit, so no step is drawn either. The probe found the
   * deck gone, no badge, the GENERIC editor panels on screen, two models on the plate, nothing
   * selected - and the status line still saying "Drop an aligner STL... then press Next". The mode
   * was on underneath with nothing drawn to leave it by.
   *
   * WHY IT IS AN EFFECT AND NOT A GUARD. `startItem`'s comment has the long version: a guard there
   * reads `sceneRef.current`, which is a render behind, so it cannot see a removal from the same
   * tick. This runs on RENDERED state, where `scene` and `session` are both current - so it does not
   * care which of the two actors won, or in what order, or by what route the unit left. A dropped
   * unit, an undone import and this race all converge here.
   *
   * RECOVERY, NOT A REFUSAL. The flow closes and the deck comes back, which is a world every
   * observer agrees on and one the operator can read: their row is visibly gone from a list they
   * were already looking at. `START_HINT` then writes the deck's own line, which is true, so this
   * deliberately adds no sentence of its own - an explanation nobody needs is one more thing to
   * translate and keep true.
   */
  useEffect(() => {
    if (session.mode !== 'dental' || !session.dentalUnitId) return;
    if (scene.units.some((unit) => unit.id === session.dentalUnitId)) return;
    send({ type: 'exit' });
    setStartScreen(scene.units.length > 0 ? 'items' : 'drop');
  }, [scene.units, session.mode, session.dentalUnitId, send]);

  // Closing the last model returns to the start and leaves any step, so the next type choice starts afresh.
  const unitCount = scene.units.length;
  const lastUnitCount = useRef(unitCount);
  useEffect(() => {
    if (lastUnitCount.current > 0 && unitCount === 0) {
      send({ type: 'exit' });
      setStartScreen('drop');
    }
    lastUnitCount.current = unitCount;
  }, [unitCount, send]);

  const dropImport = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDraggingOver(false);
    const files = [...event.dataTransfer.files];
    const project = files.find((file) => isProjectFile(file.name));
    void (project ? openProject(project, files.length > 1) : importFiles(files));
  };

  const contactCounts = activeUnit ? {
    auto: activeContacts.filter((contact) => !contact.id.startsWith('manual-')).length,
    manual: activeUnit.manual.length,
    removed: unitRemovedCount(activeUnit),
  } : undefined;
  const selectedCount = scene.selectedUnitIds.length;
  const scopeLabel = selectedCount > 0 ? t('{n} selected', { n: selectedCount }) : t('all {n}', { n: scene.units.length });
  // Once every unit in scope has supports, the one generate action becomes Regenerate.
  const scopeUnits = targets(scene);
  const scopeGenerated = scopeUnits.length > 0 && scopeUnits.every((unit) => unit.supports);
  // A placement setting changed in Support Edit Mode waits for Regenerate; leaving the mode does not run it.
  const scopePending = !generating && !regenQueued && scopeUnits.some(placementPending);
  // What the registry's rules read (editing/commands); Undo stops at the mode's floor.
  const ui: UiState = {
    ...PRODUCT_NAMING,
    mode: editMode, activeName: activeUnit?.name, supported: scene.units.some((unit) => unit.supports), zones: activeUnit?.zones.length ?? 0, exporting, active: Boolean(activeUnit), heavy: activeHeavy, units: scene.units.length, selectedObjects: selectedCount, tool: session.tool, addAction: session.addAction, method: session.selectStyle, dragAction: effectiveBrushMode(session.brushMode, session.shiftHeld),
    selection: selection.size, customisedActive, customisedSelected, customisedTargeted: bandCounts.customised, customisedOthers: Math.max(0, bandCounts.customised - customisedActive), activeSupported: Boolean(activeUnit?.supports), generating, dentalPreviewReady: Boolean(dentalPreview?.result.points.length), dentalReviewReady: Boolean(activeUnit?.supports && built.get(activeUnit.id)?.unit === activeUnit), dentalBuildFailed: Boolean(activeUnit && failedBuilds.get(activeUnit.id) === activeUnit), dentalStage: session.dentalStage, dentalEditing: session.dentalEditing, dentalRimCase: session.dentalRimCase, ...(session.dentalRimSelected === undefined ? {} : { dentalRimSelected: session.dentalRimSelected }), ...(session.dentalRimSnap ? { dentalRimSnap: true } : {}),
    dentalRimAnchors: activeUnit?.rimDraft?.anchors.length ?? 0, dentalRimClosed: activeUnit?.rimDraft?.closed ?? false, dentalRimDrawn: Boolean(activeUnit?.rimDraft && !activeUnit.rimDraftSeeded),
    ...(activeUnit?.rimDraft && pathProblems(activeUnit.rimDraft)[0] ? { dentalRimProblem: pathProblems(activeUnit.rimDraft)[0] } : {}), dentalAlignerReady: session.dentalAligner === 'ready', ...(activeUnit?.anyModel ? { anyModel: true } : {}), dentalTiltBusy: orientFlow.tilt?.unitId === activeUnit?.id && (orientFlow.tilt?.status === 'scanning' || (orientFlow.tilt?.status === 'ready' && orientFlow.tilt.confirming)), dentalProposed: Boolean(session.dentalProposal) || (denture.active && denture.orient.proposed), ...(activeUnit?.dentureFlip ? { dentalFlip: activeUnit.dentureFlip } : {}), ...(denture.active && !typeHasSides(activeUnit?.dental?.profileId ?? session.dentalProfile) ? { dentalNoSides: true } : {}), dentalKind: wordKindOf(session.dentalProfile), dentureResolvable: activeMesh?.unresolved?.filter(denture.supports.resolvable).length ?? 0, canUndo, canRedo: history.future.length > 0, undoStep, redoStep, modelsVisible: true, wireframe, generated: scopeGenerated,
  };
  const command = (id: CommandId) => resolve(id, ui);
  // Denture Step 2: the add-on parts of a multi-part file, tinted on the model (src/denture/parts).
  const addOnTint = denture.active && activeUnit?.denture ? dentureAddOnTint(activeUnit.source, currentBuild(activeUnit, heldBuilds.get(activeUnit.id))) : undefined;
  // Dental Step 3's settings, findings and the answer to Back (see dental/supports/DentalSupportsStep).
  const reviewTuning = dentalTuning.tuning;
  const verdictEntry = activeUnit ? problems.get(activeUnit.id) : undefined;
  const verdictBehind = Boolean(activeUnit && verdictEntry && (verdictEntry.unit !== activeUnit || verdictEntry.mesh !== currentBuild(activeUnit, built.get(activeUnit.id))));
  /*
   * The Tree and Brace switches of an aligner, or the lattice of a denture (its Cross-braces).
   *
   * EVERY ACCEPTED ALIGNER POLICY, not two-contour alone - because this object is what decides
   * whether Step 3 has a panel at all (`dentalReview` below is undefined without it), and a painted
   * or hand-drawn area is a LEGACY policy that reaches Step 3 with real supports on the plate. The
   * narrow test drew Step 3's badge - "Review the supports... then press Export STL" - above no
   * tools and no settings, which is a step the operator cannot leave except by going Back.
   *
   * The legacy policy has no `structure` of its own, so it shows the one the build actually uses
   * (`defaultDentalStructure`, as `stages.ts` resolves it) and says it cannot be changed here.
   */
  const alignerStructure = reviewTuning ? reviewStructureOf(activeUnit?.dental) : undefined;
  const reviewStructure = alignerStructure
    ? { ...alignerStructure, onStructure: onDentalStructureChange }
    : activeUnit?.denture ? { structure: { treeEnabled: false, bracesEnabled: activeUnit.denture.policy.lattice }, onStructure: (next: { bracesEnabled: boolean }) => denture.supports.setLattice(activeUnit.id, next.bracesEnabled), structureFixed: false } : undefined;
  /*
   * Hand-added supports the build on screen left out (round 42 step 2); released builds keep the list too.
   * ONLY A BUILD OF THE UNIT AS IT STANDS (Codex review): the old build stays on screen while a rebuild runs, and a
   * moved manual tip keeps its id, so its stale list would offer Remove for a tip just moved to a good spot.
   */
  const leftOutOf = (unit: PrintUnit, builds: ReadonlyMap<string, UnitBuild<HeldBuild>>) => {
    const entry = builds.get(unit.id);
    return entry?.unit === unit ? notBuiltByHand(unit.manual.map((point) => point.id), entry.mesh.leftOut) : [];
  };
  const notBuiltIds = activeUnit ? leftOutOf(activeUnit, built) : [];
  const removeNotBuilt = () => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === activeUnit?.id);
    // Asked again at the click, of the scene and builds as they are now, not as they were when the row was drawn.
    const ids = unit ? leftOutOf(unit, builtRef.current) : [];
    if (!unit || ids.length === 0) return;
    // One batch, so one Undo brings them all back - the same commands Delete uses.
    dispatch({ type: 'batch', commands: deleteCommands(unit, ids) });
    setStatus('Deleted 1 support.', { n: ids.length }, 'Deleted {n} supports.');
  };
  const dentalReview: DentalReview | undefined = activeUnit && reviewStructure ? {
    settings: activeSettings,
    onSetting: onSettingChange,
    // Edit's "Selected supports": the same view and writer the bench's Support shape region uses.
    ...(session.dentalEditing && selectedIds.length > 0 ? { selected: {
      count: selectedIds.length, view: shapeRegion.view, customised: customisedSelected, reset: resetSelected,
      onShape: (key: 'pointDiameter' | 'touchDiameter', value: number, edit?: string) => onShapeChange(key, value, edit),
    } } : {}),
    ...reviewStructure,
    clickReach: { value: activeSettings.eraseRadius, onChange: (value, edit) => onSettingChange('eraseRadius', value, edit) },
    verdictPending: generating || regenQueued || dentalTuning.busy || verdictBehind || building(activeUnit),
    /*
     * A build has landed for this object at some point. `built` keeps its entry when a settings change makes
     * that entry stale, which is exactly the window the panels need to dim rather than blank; `problems` (the
     * check's verdict) is the WRONG signal here, because Step 3 shows a verdict before anyone presses Check.
     */
    buildLanded: Boolean(activeUnit && built.get(activeUnit.id)),
    // A check verdict exists for this unit and is not behind its build: only then may the line say "every point is held".
    checked: Boolean(verdictEntry) && !verdictBehind,
    rimGap: dentalRimGap,
    structureFallback: activeMesh?.dentalStructureFallback,
    problems: listedProblems,
    // Wherever the Edit supports block shows (Step 3 and Edit from a card): both add supports by hand.
    ...(notBuiltIds.length > 0 ? { notBuilt: { count: notBuiltIds.length, remove: removeNotBuilt } } : {}),
    outOfDate,
    rechecking: isRechecking,
    unitName,
    onShow: showProblem,
    onFix: fixProblem,
    onShowRim: () => requestView('bottom'),
    finishedCount: session.dentalFinished.length,
    backAsk: backAsk
      ? { ...manualEditCounts(activeUnit), reorients: backEntersOrient(session.dentalProfile) && Boolean(activeUnit.supports) }
      : undefined,
    onBackConfirm: () => { setBackAsk(false); const commands = backCommands(activeUnit, sessionRef.current.dentalProfile); if (commands.length > 0) dispatch({ type: 'batch', commands }); send({ type: 'backDental' }); },
    onBackCancel: () => setBackAsk(false),
    /*
     * THE RECIPE ROW, wired to the unit on screen. "Save as new" and "Update" take the settings and
     * the Tree/Brace switches AS THEY STAND, which is what the operator is looking at - reading them
     * from anywhere else is how a recipe comes to differ from the supports it was named after.
     */
    ...(activeUnit && !denture.active ? { recipes: {
      book: recipes.book,
      problem: recipes.problem !== undefined,
      // An unreadable book has no default to stand on: nothing is shown chosen, so Built-in settings can be picked (`RecipeRow`).
      selectedId: recipes.chosen.get(activeUnit.id) ?? (recipes.problem !== undefined ? '' : recipes.book.defaultId),
      onChoose: (recipeId: string) => {
        recipes.choose(activeUnit.id, recipeId);
        const picked = recipes.book.recipes.find((entry) => entry.id === recipeId);
        const profile = activeUnit.dental?.profileId ?? session.dentalProfile;
        if (!picked || !profile) return;
        // The numbers land on the model at once, and the switches with them - both from the one
        // helper, so Type default restores every pinned key and the switches rather than a handful.
        dispatch({ type: 'batch', commands: applyRecipeCommands(activeUnit, profile, picked) });
        onDentalStructureChange(recipeStructure(activeUnit, profile, picked));
      },
      onSaveAs: (name: string) => recipes.addRecipe(name, activeSettings, { treeEnabled: reviewStructure.structure.treeEnabled, bracesEnabled: reviewStructure.structure.bracesEnabled }, activeUnit.id) !== undefined,
      onUpdate: (recipeId: string) => recipes.updateRecipe(recipeId, activeSettings, { treeEnabled: reviewStructure.structure.treeEnabled, bracesEnabled: reviewStructure.structure.bracesEnabled }),
      onDelete: recipes.removeRecipe,
      onSetDefault: recipes.setDefault,
      // The Support settings window's own facts (round 20): whose, which recipe in words, its numbers, edited, reset.
      unitName: activeUnit.name,
      recipeName: (() => {
        const id = recipes.chosen.get(activeUnit.id) ?? recipes.book.defaultId;
        const picked = recipes.book.recipes.find((entry) => entry.id === id);
        return !picked || isTypeDefault(picked) ? t('Built-in settings') : picked.name;
      })(),
      valuesOf: (recipeId: string) => {
        const picked = recipes.book.recipes.find((entry) => entry.id === recipeId);
        const profile = activeUnit.dental?.profileId ?? session.dentalProfile;
        return picked && profile ? alignerSettings(activeUnit, profile, picked) : undefined;
      },
      edited: (() => {
        const picked = recipes.resolve(activeUnit.id);
        const profile = activeUnit.dental?.profileId ?? session.dentalProfile;
        return picked !== 'missing' && profile !== undefined && !matchesApplied(activeUnit, profile, picked);
      })(),
      onReset: () => {
        const picked = recipes.resolve(activeUnit.id);
        const profile = activeUnit.dental?.profileId ?? session.dentalProfile;
        if (picked === 'missing' || !profile) return;
        dispatch({ type: 'batch', commands: applyRecipeCommands(activeUnit, profile, picked) });
        onDentalStructureChange(recipeStructure(activeUnit, profile, picked));
      },
    } } : {}),
  } : undefined;
  /*
   * The deck of files, keeping the session: the header key outside a dental step, the step card's close button
   * inside one. AN EMPTY PLATE GOES TO DROP, the rule Step 1's Back states: the header key was only ever shown
   * with units, but the card's close is on every step, including Step 1 waiting for its first file (Fable's
   * review, 2026-11-21).
   */
  const openFiles = () => { dentalFlow.invalidate(); denture.orient.invalidate(); setStartScreen(sceneRef.current.units.length > 0 ? 'items' : 'drop'); };
  /*
   * EVERY WAY OUT OF A DENTAL SCREEN SAYS WHAT HAPPENED TO THE WORK (owner, 2026-11-28; docs/EDIT-WORKFLOW-PLAN.md
   * section 7). Edit's floor is the file as it was opened, so "changed" is the scene against that floor - the same
   * test Restore step uses. Nothing here touches the disk: Save project is the only thing that does, and the line says so.
   */
  /*
   * "CHANGED" MEANS THIS FILE CHANGED, and a restore puts back THIS FILE (UX sweep D4, 2026-11-29): the snapshots are
   * of the whole plate, and Auto-gen keeps landing supports on other cards while one is open. Comparing or restoring
   * the whole scene made an untouched file say "Changes kept", and Discard roll back the other cards' finished work.
   */
  const editedUnitIn = (scene: PrintScene | undefined) => scene?.units.find((unit) => unit.id === sessionRef.current.dentalUnitId);
  const fileChangedSince = (snapshot: PrintScene | undefined): boolean => {
    const was = editedUnitIn(snapshot);
    const now = editedUnitIn(historyRef.current.present);
    return Boolean(was && now && !sameData(was, now));
  };
  /** Puts the edited file back as it is in `snapshot` (one undo step), the rest of the plate as it is now. */
  const putBack = (snapshot: PrintScene | undefined) => {
    const was = editedUnitIn(snapshot);
    if (was && fileChangedSince(snapshot)) dispatch({ type: 'unit/restore', unit: was });
  };
  const editChanged = () => fileChangedSince(undoFloor.current);
  // The file's own name, as the deck card shows it - not `unitName`, which leads with the raft's ID label.
  const editedName = () => sceneRef.current.units.find((unit) => unit.id === sessionRef.current.dentalUnitId)?.name ?? '';
  /**
   * Leave for the files with `line` as the first thing the deck says (the effect on `startScreen` shows it).
   *
   * THE DENTAL SESSION ENDS HERE (UX sweep D1, verified 2026-11-29). It used to stay live under the deck, and a live
   * dental mode refuses drops and Open project with "Use the dental step controls" - on a screen that has none, right
   * after Done had said "Save project". Reopening a file starts a fresh session anyway (`startItem` sends `exit` and
   * `startDental` with `resume`, which keeps the finished list), so nothing is lost by ending it. The undo toast goes
   * with it (C3: its Undo would revert what the deck just called kept), and so does an unfinished rim drawing (C2).
   */
  const leaveFor = (line: Message) => {
    const unitId = sessionRef.current.dentalUnitId;
    if (unitId && sceneRef.current.units.find((unit) => unit.id === unitId)?.rimDraft) dispatch({ type: 'rim/clear', unitId });
    setToast(undefined);
    send({ type: 'exit' });
    leftStatus.current = line;
    openFiles();
  };
  /** Done's line. `changed` may be given by a caller that knows better than history does yet (the x in a detour). */
  const keepEdit = (changed = editChanged()) => {
    const name = editedName();
    leaveFor(changed
      ? { key: 'Changes kept on {name}. Save project to keep them on disk.', vars: { name } }
      : { key: 'No changes made to {name}.', vars: { name } });
  };
  const discardEdit = () => {
    const name = editedName();
    setDiscardAsk(false);
    const floor = undoFloor.current;
    // A placement queued or running for the discarded settings must not land on the restored file (UX sweep C1).
    if (sessionRef.current.dentalUnitId) invalidatePlacements([sessionRef.current.dentalUnitId]);
    // Directly to the floor, never by walking Undo: history holds a hundred steps and a long edit outruns it.
    putBack(floor);
    leaveFor({ key: 'Changes discarded on {name}. It is back the way it was when you opened it.', vars: { name } });
  };
  /*
   * THE DECK'S REMOVE ASKS WHAT IT MEANS on a file with dental work (Fable's ruling P5a, 2026-11-29): its supports, or
   * the file itself. "Remove supports" is where the header Exit's job moved (the key is gone from the dental screens) - the file stays on the deck, unbuilt -
   * and a file with no work goes off the list as before, with Undo on the toast.
   */
  const hasDentalWork = (unit: PrintUnit) => Boolean(unit.supports || unit.dental || unit.denture || unit.dentureRim);
  /** "Not saved" on a deck card (Fable, P5b): work that no Save project holds as it is now; nothing for a file with no work. */
  const saveStateOf = (unit: PrintUnit): 'new' | 'changed' | undefined => {
    if (!hasDentalWork(unit)) return undefined;
    const held = savedUnit(unit.id);
    return !held ? 'new' : sameData(held, unit) ? undefined : 'changed';
  };
  const removeFile = (unit: PrintUnit) => {
    setRemoveAsk(undefined);
    dispatch({ type: 'unit/remove', unitId: unit.id });
    setStatusMessage(undoToast(0, { kind: 'deleteObjects', count: 1 }).message);
    offerUndo({ kind: 'deleteObjects', count: 1 });
  };
  /*
   * THE UNIT AS IT IS NOW, AND NOTHING STILL ON ITS WAY. The question can stay open while a placement lands, so the
   * unit it was asked about is a snapshot that may have no supports yet - `exitCommands` would then skip removing
   * them. And a placement still running would rebuild what was just removed (Codex review, 2026-11-29).
   */
  const removeFileSupports = (asked: PrintUnit) => {
    setRemoveAsk(undefined);
    const unit = sceneRef.current.units.find((candidate) => candidate.id === asked.id);
    if (!unit) return;
    invalidatePlacements([unit.id]);
    dispatch({ type: 'batch', commands: exitCommands(unit) });
    setStatus('Supports removed from {name}. The model is still here.', { name: unit.name });
  };
  /**
   * The step card's x: in Edit it is Done; in Prepare it keeps the progress, and says where it is kept. INSIDE A DETOUR
   * of Edit it first cancels the detour: a painted-but-not-rebuilt area, or a rim drawn by hand over a detected area,
   * is half a change, and keeping it would leave supports that no longer match their area (UX sweep 2026-11-29).
   */
  const closeStep = () => {
    const { dentalEditing, dentalStage } = sessionRef.current;
    // Prepare's x says where the file will open again (Fable, D3): Step 2 work is kept and resumed; Step 1 starts over.
    if (!dentalEditing) {
      const unit = sceneRef.current.units.find((candidate) => candidate.id === sessionRef.current.dentalUnitId);
      /*
       * ANY RIM OF PREPARE: the x asks before the operator's own drawing goes. It used to drop it and say "Progress kept
       * in this session." (cia 2026-12-05, UX sweep D4). The stage, NOT `isRimStep`: a denture's Edit rim is a mode of
       * its Step 1, not Rim as Step 1, and the x there dropped a hand-moved rim just the same (UX sweep D8b).
       */
      if (dentalStage === 'rim' && unit?.rimDraft && !unit.rimDraftSeeded) return setRimBackAsk(true);
      const name = editedName();
      return leaveFor(dentalStage === 'area' && unit && opensAtArea(unit, sessionRef.current.dentalProfile)
        ? { key: 'Kept {name} at Step 2. Open it to go on.', vars: { name } }
        : { key: 'Progress kept in this session.' });
    }
    if (dentalStage === 'area' || dentalStage === 'rim') {
      const start = detourStart.current;
      detourStart.current = undefined;
      /*
       * The line is decided BEFORE the restore (Codex review R2): history only catches up on render, so reading it
       * after `putBack` reported a file whose only change was this cancelled detour as "Changes kept". After the
       * cancel the file IS its detour-start copy, so what was kept is that copy against the file as Edit opened it.
       */
      const was = editedUnitIn(undoFloor.current);
      const kept = editedUnitIn(start);
      const changed = start ? Boolean(was && kept && !sameData(was, kept)) : editChanged();
      putBack(start);
      return keepEdit(changed);
    }
    return keepEdit();
  };
  // Denture Step 2 checks each finished build by itself: its status line counts the problems.
  const dentureBuild = denture.active && session.mode === 'dental' && session.dentalStage === 'review' && activeUnit?.denture && ui.dentalReviewReady ? currentBuild(activeUnit, built.get(activeUnit.id)) : undefined;
  useAutoCheck({ build: dentureBuild, checked: Boolean(dentureBuild && verdictEntry?.unit === activeUnit && verdictEntry?.mesh === dentureBuild), canRun: command('check.run').enabled && !generating, run: () => runCommand('check.run') });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A modal dialog owns the keyboard while it is open: Escape has to close it, and an editor shortcut
      // that calls preventDefault() behind it would stop the browser doing so.
      if (document.querySelector('dialog[open]')) return;
      /*
       * A START SCREEN OWNS THE KEYBOARD TOO, and this handler did not know it. The Drop page and the
       * Items page each answer Escape on their own root - back a screen, back to Drop - while this one
       * went on answering for a session that is still live underneath (which `nav-files` and Step 1's
       * Back both make ordinary). Two handlers, one key, and the workspace's won: on the deck, Escape
       * ran the flow's exit with the screen unchanged. Verified in the browser on 2026-11-17.
       */
      if (startScreen !== null) return;
      const action = keyAction({
        key: event.key,
        ctrl: event.ctrlKey || event.metaKey,
        shift: event.shiftKey,
        target: event.target as HTMLElement | null,
        ui,
      });
      if (action.preventDefault) event.preventDefault();
      if (action.command) runCommand(action.command);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runCommand, startScreen, ui]);
  const locked = (section: Parameters<typeof sectionLocked>[0]) => sectionLocked(section, editMode);
  /** Locked sections are inert, so a click on one falls through to its panel: say why and pulse the note. */
  const blockedClick = (panel: Panel) => (event: React.MouseEvent<HTMLElement>) => {
    const { mode } = sessionRef.current;
    if (mode === 'off') return;
    const onLocked = [...event.currentTarget.querySelectorAll('[inert]')].some((element) => {
      const box = element.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    });
    if (!onLocked) return;
    setStatusMessage(busyStatus(mode));
    setPulse((current) => ({ panel, seq: current.seq + 1 }));
  };
  const lockNoteOf = (panel: Panel) => {
    const note = lockNote(panel, editMode);
    return note && <p key={pulse.panel === panel ? pulse.seq : 0} className="lock-note" role="note">{translateMessage(note)}</p>;
  };
  const statusText = translateMessage(kindMessage(status, wordKindOf(session.dentalProfile)));

  return <main>
    <header>
      <div className="brand"><h1><BrandLogo /></h1><small>{t('Resin Support Studio')}</small></div>
      <div className="header-actions">
        <LanguageSelect lang={lang} onChange={chooseLanguage} />
        {startScreen === null ? <>
          {/*
            NO UNDO IN STEP 1. There is nothing to undo there: the step changes no scene state of its own,
            and the support area it detects is deliberately held outside the undo stack, so the two keys
            would stand permanently dead. The step's own way back is Restore, in its panel.
          */}
          {editMode === 'dental' && session.dentalStage === 'aligner' ? null : <div className="toolbar-group">
            <CommandButton command={command('history.undo')} run={runCommand} className="icon-key" uiName="nav-undo" labelHidden><Icon name="undo" /></CommandButton>
            <CommandButton command={command('history.redo')} run={runCommand} className="icon-key" uiName="nav-redo" labelHidden><Icon name="redo" /></CommandButton>
          </div>}
          <div className="toolbar-group">
            {/*
              AN ICON TOGGLE (owner, 2026-11-21). The command's own label flips Wireframe/Solid, which is right
              for a word on a button and wrong for a toggle: a pressed control keeps ONE name and shows its state
              as pressed. So the name is fixed here and `pressed` follows the view; the hint, which the command
              still flips, is the tooltip that says what a press will do.
            */}
            <CommandButton command={{ ...command('view.wireframe'), label: 'Wireframe', pressed: wireframe }} run={runCommand}
              className="icon-key" uiName="nav-wireframe" labelHidden><Icon name="wireframe" /></CommandButton>
          </div>
        </> : null}
        {/*
          THE WAY BACK TO THE DECK, which until now did not exist from inside the workspace.

          EVERY DROP NOW LANDS ON THE DECK (owner's ruling, 2026-11-18), which is the door it was
          always missing. It used to be reachable on a drop of SEVERAL files and on the recovery
          effect below - and on nothing else. A single dropped aligner took a fast path straight into
          the flow, which is the ordinary case, so the ordinary run never saw the rail at all; and
          Exit hands the operator the bench, where no control named the deck either. The owner met
          exactly that on 2026-11-17: *"we used to hv a deck. now its gone."* It was not gone. It had
          no door. This button stays regardless: a case re-entered from the workspace needs it.

          IT DOES NOT SEND `exit`, because Exit is not navigation: `exitCommands` (`dental/flow.ts`)
          removes the worked-on unit's supports, clears its manual edits and drops its dental policy.
          A key for "show me my files" that quietly undid the work would be the worst kind of door.
          Step 1's Back established the shape this uses instead - the Items page over a LIVE session -
          so the session is kept exactly as it is and opening the row again resumes. What it does
          invalidate is the running jobs, for the same reason Back does: the orientation being computed
          belongs to the unit the operator is walking away from.

          IT IS OFFERED AT EVERY STAGE AGAIN. It was gated to Step 1 for one day, as scaffolding
          around a re-entry path that could only cope with a session parked there - from Step 3 the
          deck marked the abandoned unit finished, from Step 2 or rim mode the next row inherited the
          old row's stage. `startItem` no longer forks on the session's stage, so the scaffolding is
          down: the key means the same thing wherever it is pressed.
        */}
        {/* In a dental step the same door is the step card's close button (DentalBar CloseStep), not a header key. */}
        {startScreen === null && scene.units.length > 0 && session.mode !== 'dental' ? <button type="button" className="nav-files" data-ui="nav-files"
          title={t('Your files')}
          onClick={openFiles}
        ><Icon name="back" />{t('Your files')}</button> : null}
      </div>
    </header>
    {/*
      THE QUESTION THE WAY OUT NEVER ASKED. `exitNeedsConfirm` decides whether it is asked at all;
      this only puts it on screen. The sentence names what GOES rather than where the operator lands,
      because the press's cost is the removal: the control's name says the destination (Exit, the
      owner's call of 2026-11-21), so the question is the one place that says what leaving costs.

      The confirming key repeats the control's own words instead of saying Continue: a dialog whose
      yes-key is generic makes the operator reconstruct what they are agreeing to from the sentence
      above it, and this one is agreeing to throw work away.
    */}
    {typeAsk ? <ConfirmModal label={t('Change type')} onCancel={() => setTypeAsk(null)}>
      <p className="confirm-modal-question" data-ui="type-ask-question">{plural(typeAsk.worked,
        'This model has work made with another type: supports, painted zones or settings. Changing its type removes that work. Undo brings it back.',
        '{n} models have work made with another type: supports, painted zones or settings. Changing their type removes that work. Undo brings it back.')}</p>
      <div className="confirm-modal-row">
        <button type="button" data-ui="type-ask-cancel" title={t('Cancel')} onClick={() => setTypeAsk(null)}>{t('Cancel')}</button>
        <button type="button" className="danger" data-ui="type-ask-confirm" title={t('Change type')}
          onClick={() => (typeAsk.profile === ANY_MODEL.value ? applyAnyModel(typeAsk.unitIds) : applyPurpose(typeAsk.unitIds, typeAsk.profile))}>{t('Change type')}</button>
      </div>
    </ConfirmModal> : null}
    {removeAsk ? <ConfirmModal label={t('Remove')} onCancel={() => setRemoveAsk(undefined)}>
      <p className="confirm-modal-question" data-ui="remove-ask-question">{t('Remove what from {name}? Remove supports takes off its supports, hand edits and dental settings and keeps the model; Remove file takes the file off the list.', { name: removeAsk.name })}</p>
      <div className="confirm-modal-row">
        <button type="button" data-ui="remove-ask-keep" title={t('Keep')} onClick={() => setRemoveAsk(undefined)}>{t('Keep')}</button>
        <button type="button" className="danger" data-ui="remove-ask-supports" title={t('Remove supports')} onClick={() => removeFileSupports(removeAsk)}>{t('Remove supports')}</button>
        <button type="button" className="danger" data-ui="remove-ask-file" title={t('Remove file')} onClick={() => removeFile(removeAsk)}>{t('Remove file')}</button>
      </div>
    </ConfirmModal> : null}
    {angleAsk ? <ConfirmModal label={t('Change print angle')} onCancel={() => setAngleAsk(false)}>
      <p className="confirm-modal-question" data-ui="angle-ask-question">{t('Change the print angle of {name}? Its supports, hand edits, support area and any rim you drew are removed, and it starts again from the print angle.', { name: editedName() })}</p>
      <div className="confirm-modal-row">
        <button type="button" data-ui="angle-ask-cancel" title={t('Keep editing')} onClick={() => setAngleAsk(false)}>{t('Keep editing')}</button>
        <button type="button" className="danger" data-ui="angle-ask-confirm" title={t('Change print angle')} onClick={changeAngle}>{t('Change print angle')}</button>
      </div>
    </ConfirmModal> : null}
    {rimBackAsk ? <ConfirmModal label={t('Back')} onCancel={() => setRimBackAsk(false)}>
      <p className="confirm-modal-question" data-ui="rim-back-ask-question">{t('Go back to your files? The rim you drew is discarded; the rim in force stays as it was.')}</p>
      <div className="confirm-modal-row">
        <button type="button" data-ui="rim-back-ask-cancel" title={t('Keep drawing')} onClick={() => setRimBackAsk(false)}>{t('Keep drawing')}</button>
        <button type="button" className="danger" data-ui="rim-back-ask-confirm" title={t('Discard the drawing')} onClick={() => leaveDentalToFiles({ key: 'Drawing discarded. The rim in force stays as it was.' })}>{t('Discard the drawing')}</button>
      </div>
    </ConfirmModal> : null}
    {discardAsk ? <ConfirmModal label={t('Discard changes')} onCancel={() => setDiscardAsk(false)}>
      <p className="confirm-modal-question" data-ui="discard-ask-question">{t('Discard your changes to {name}? It goes back to the way it was when you opened it.', { name: editedName() })}</p>
      <div className="confirm-modal-row">
        <button type="button" data-ui="discard-ask-cancel" title={t('Keep editing')} onClick={() => setDiscardAsk(false)}>{t('Keep editing')}</button>
        <button type="button" className="danger" data-ui="discard-ask-confirm" title={t('Discard changes')} onClick={discardEdit}>{t('Discard changes')}</button>
      </div>
    </ConfirmModal> : null}
    {/*
      * THE BACKGROUND-WORK LIST IS MOUNTED ON THE DECK TOO (found by audit, walk `r3`, G5).
      *
      * It lives inside the viewport, and the viewport is not rendered while a start screen is up - so
      * on the deck, which is where the LONGEST background work in the app runs (one orient per row,
      * minutes on a full case), the one screen that remembers a failure did not exist. A crashed
      * analysis worker left its mark on one row's sentence and nowhere else, and W-05's and W-07's
      * whole argument is that a sentence which the next message can replace is not a screen.
      *
      * Two mount points for one panel, and they are exclusive: these branches never render together,
      * and `jobActivity` is a module singleton, so there is one list either way.
      *
      * THE DEBT WAS FILED AGAINST THE WRONG THING. It said the proper fix was to hoist this to the app
      * root, and that `.job-activity` being positioned by three viewport-state rules
      * (`viewport--editing`, `viewport--step3`, `workspace--dental`) made it a layout change. But the
      * root is where those ancestor classes are NOT, so hoisting would mean re-expressing every one of
      * them on the element itself - work with no behaviour to show for it. Two mounts in exclusive
      * branches are not the problem.
      *
      * WHAT THEY DIFFERED IN WAS, and it was the same silence W-12 is about. The viewport passed
      * `stagedBar` and this did not, so an ORIENT - the one analysis job a drop or a purpose press
      * starts here (`useDentalFlow`, label `Orienting {name}`, which `stagePlanOf` gives SCAN_PLAN) -
      * drew its staged progress in the viewport and a bare row on the deck. The deck is where orients
      * actually run. Both pass it now, so the two mounts are the same panel rather than two that have
      * drifted.
      */}
    {startScreen === 'items' ? <><PanelBoundary name="deck"><ItemsPage activity={<JobActivityPanel stagedBar={stagedJobBar} />} units={scene.units} finished={session.dentalFinished} lang={lang}
      refused={refusedFiles} detected={batchDetected} thumbnails={thumbnails} onRetry={retryDetect}
      selectedUnitId={scene.activeUnitId}
      onSelect={(unit) => dispatch({ type: 'selection/set', unitIds: [unit.id], activeUnitId: unit.id })}
      /*
       * WHAT EACH FILE IS. Per unit, because a category and a type belong to a MODEL (owner,
       * 2026-11-18) - `unitPurposes` is the one map, and `useBatchDetect` reads the same one, so
       * what the row shows and what the detector was given cannot drift apart.
       */
      purposes={resolvedPurposes}
      onPurpose={setRowPurpose}
      onStart={startItem}
      /*
       * THE QUEUE, PASSED WHOLE. The page decides which cards the Auto-gen all press covers (it
       * draws them in its own order), and the gate is one function both this and the card ask.
       */
      autoGen={autoGen.cards}
      autoGenReady={(unitId) => autoGen.eligible(unitId).ready}
      supportMeshes={supportMeshes}
      heldWords={(unitId) => {
        const said = autoGen.eligible(unitId);
        if (said.ready) return undefined;
        if (said.because === 'in-progress') return 'Step 2 in progress. Open to continue.';
        return said.because === 'hand-angle' ? 'Print angle chosen by hand. Open to continue.' : undefined;
      }}
      onAutoGen={autoGen.start}
      onAutoGenAll={autoGen.startAll}
      autoGenBusy={autoGen.busy}
      onAutoGenStop={autoGen.cancel}
      onCancelAutoGen={autoGen.cancelCard}
      onStage={openStage}
      onAnyModelCard={cardAnyModel}
      /* An Any model card's Auto-gen: lay it flat, and only then place supports over the whole model (the editor's Generate). */
      onAnyAutoGen={(unitId) => {
        // One lay-flat per card at a time: a second press replaced the first job, which then said "could not run" (review 2026-12-01).
        if (anyRunsRef.current.has(unitId)) return;
        setAnyRun(unitId, 0);
        void layFlat(unitId).then((flat) => {
          // A cancelled run already said so; its "could not run" line is replaced by the cancel's own.
          if (anyRunsRef.current.get(unitId) !== 0) {
            const name = sceneRef.current.units.find((unit) => unit.id === unitId)?.name ?? '';
            setStatusMessage({ key: '{label}: cancelled. Supports unchanged.', vars: { label: name } });
          } else if (flat) setGenerateAfter(unitId);
          else setAnyRun(unitId, undefined);
        });
      }}
      /* Its Adjust: the plain 3D editor, on this model. */
      onAnyOpen={(unitId) => { dispatch({ type: 'selection/set', unitIds: [unitId], activeUnitId: unitId }); closeStart(); }}
      anyRuns={anyRuns}
      onCancelAny={cancelAnyRun}
      /*
       * A card's ID label: the same setting the Supports step's ID label row writes, for THAT unit (not the selection).
       * One edit key per unit, so a typed word is one Undo, as in the step. A built unit's raft follows its settings.
       */
      onLabel={(unitId, text) => {
        const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
        if (!unit) return;
        dispatch({ type: 'settings/set', unitId, settings: updateSetting(resolveSettings(unit.settings), 'labelText', text) as SupportSettings }, `card-label:${unitId}`);
      }}
      recipes={{
        book: recipes.book,
        problem: recipes.problem !== undefined,
        chosen: recipes.chosen,
        /*
         * CHOOSING FROM THE CARD'S WINDOW APPLIES IT TOO, for a card already through the flow: without this a built card
         * kept the previous recipe's numbers while the window named the new one. A card with no policy yet needs nothing
         * - Auto-gen and the flow write the recipe at accept time.
         */
        onChoose: (unitId, recipeId) => {
          recipes.choose(unitId, recipeId);
          const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
          const picked = recipes.book.recipes.find((entry) => entry.id === recipeId);
          const profile = unit?.dental?.profileId ?? resolvedPurposes.get(unitId);
          if (!unit || !picked || !profile || unit.dental === undefined) return;
          // The switches go with the numbers, or the model carries neither recipe (`settingsOnly`: the footprint stayed).
          const structure = recipeStructure(unit, profile, picked);
          const policy = unit.dental.kind === 'two-contour' ? { ...unit.dental, structure } : undefined;
          dispatch({ type: 'batch', commands: [
            ...applyRecipeCommands(unit, profile, picked),
            ...(policy ? [{ type: 'dental/set' as const, unitId, policy, settingsOnly: true as const }] : []),
          ] });
          // A built card is rebuilt to the new numbers (UX sweep C7), through the queue a settings change uses.
          if (unit.supports) scheduleRegenerate([unitId]);
        },
        valuesOf: (unit, recipeId) => {
          const picked = recipes.book.recipes.find((entry) => entry.id === recipeId);
          const profile = unit.dental?.profileId ?? resolvedPurposes.get(unit.id);
          return picked && profile ? alignerSettings(unit, profile, picked) : undefined;
        },
      }}
      onExportCard={exportCard}
      exporting={exporting}
      /*
       * THE CASE'S OWN WORK, reaching the screen that has the models on it. Both are the bench's
       * existing presses, passed down rather than reimplemented: `plate.arrange` is pure, and the
       * export goes through the one `runExport` every other export uses, so a refusal is reported
       * the same way here as anywhere else. `separate-printable` and not the whole plate, because
       * this app has no build plate - the slicer packs it.
       */
      onExport={() => runCommand('export.separate-printable')}
      /*
       * REMOVE OFFERS UNDO, because deleting on the plate already does and this takes the same thing
       * away (found by audit, W-06). A finished, exported row and its supports went in one click with
       * no confirmation and no way back; `deleteUnits` has offered an undo for the same command all
       * along. An offer rather than a confirm: the press is deliberate, and a dialog on every removal
       * of a bad file would be in the way.
       */
      onRemove={(unit) => (hasDentalWork(unit) ? setRemoveAsk(unit) : removeFile(unit))}
      saveState={saveStateOf}
      exportedNow={(unit) => exportedUnits.get(unit.id) === unit}
      onBack={() => setStartScreen('drop')}
      onFiles={(files) => void importFiles(files, { takesOne: false, onRefused: setRefusedFiles })}
      onUnsupported={() => setStatusMessage(errorStatus('import', new CodedError('file-type', 'file-type')))} /></PanelBoundary>
      {/*
        THE DECK'S UNDO. The undo toast lives in the viewport, which is not on screen here, and the keyboard handler
        stands down on a start screen - so Remove and a confirmed type change offered an undo nobody could see, and
        "Undo brings them back" was a promise with no control (found 2026-11-23 checking Fable's fix 1 in the app).
        The same toast, mounted where the operator is.
      */}
      <div className="undo-toast-region undo-toast-region--deck" role="status" aria-live="polite">
        {/* Twice the house 6 s: on the deck it follows a confirm, and reading that used most of the window (debt 3, TYPE-PIPELINE 8b). */}
        {toast && <UndoToast key={toast.id} toast={toast} onUndo={undoToastAction} onClose={closeToast} ms={2 * UNDO_TOAST_MS} />}
      </div></>
      : startScreen !== null ? <StartScreen screen={startScreen} profile={session.dentalProfile} lang={lang}
      onScreen={goStart}
      /*
       * BOTH OF THESE NOW HONOUR THE FILES THE SCREEN COUNTED (audit MIXO-06).
       *
       * "Any model" imports the batch as plain models - it is the one purpose with nothing to
       * detect, so `importFiles` with no profile is exactly right. "Open a saved project" cannot
       * keep them, because opening replaces the scene; what it owes the operator is to SAY so with
       * the count, instead of unmounting the screen and taking the files with it.
       */
      /*
       * NEITHER OF THESE CARRIES FILES ANY MORE, and the audit note they carried (MIXO-06) is now
       * answered by construction rather than by a guard. That fault was the Drop page counting eight
       * held files on screen and discarding them when the operator pressed a purpose that needs no
       * detection. Nothing is held there now - a drop is imported on the spot - so there is no batch
       * to drop, and none to tell the operator about either.
       */
      onAnyModel={closeStart}
      onOpenProject={() => runCommand('project.open')}
      onProjectFile={(file) => void openProject(file)}
      onFiles={(files, profile) => {
        /*
         * THE PRESELECT, APPLIED TO THE FILES THAT ARRIVE. `profile` is set only when the operator
         * answered the purpose question BEFORE choosing files (the entry screen's keys), which the
         * owner's ruling says buys exactly one thing: the deck opens with the answer already filled
         * in. It is applied in `onAdded` rather than here because the units do not exist yet - the
         * importer makes them - and it is applied only to units that have no answer of their own, so
         * it can never overwrite a row the operator has already named.
         */
        const preselect = (profile: string) => setUnitPurposes((current) => {
          const next = new Map(current);
          for (const unit of sceneRef.current.units) if (!next.has(unit.id)) next.set(unit.id, profile);
          return next;
        });
        // ONLY GO TO THE ITEMS PAGE IF SOMETHING ARRIVED. `importFiles` reports a refusal through the
        // status line and resolves normally, so switching unconditionally landed a drop of entirely
        // bad files on an EMPTY page with no way back: the auto-escape only fires when the count
        // falls from above zero, and this page had no Back. It now has one, and this is the second
        // guard rather than the only one.
        setRefusedFiles([]);
        void importFiles(files, {
          onAdded: (count) => {
            if (count === 0) return;
            if (profile) preselect(profile);
            setStartScreen('items');
          },
          // A refused file is a ROW, so a drop where every file fails still has somewhere to say so.
          onRefused: (refusals) => { setRefusedFiles(refusals); if (refusals.length > 0) setStartScreen('items'); },
        });
      }}
      onUnsupported={() => setStatusMessage(errorStatus('import', new CodedError('file-type', 'file-type')))} /> : <>
    <section className={`workspace${editMode === 'dental' ? ' workspace--dental' : ''}`}>
      {editMode !== 'dental' ? <aside className="panel left" onClick={blockedClick('left')}>
        {lockNoteOf('left')}
        <label className="drop" {...(locked('import') ? { inert: '' } : {})} title={t('Choose STL, GLB or glTF files, or drop them on the viewport')}>
          <input type="file" aria-description={t('Choose STL, GLB or glTF files, or drop them on the viewport')} multiple accept=".stl,.glb,.gltf" onChange={(event) => { void importFiles([...(event.target.files ?? [])]); event.target.value = ''; }} />
          <strong>{t('Import models')}</strong>
          <small>{t('STL, GLB or glTF. Files stay on this device.')}</small>
        </label>
        <div className="project-row" {...(locked('import') ? { inert: '' } : {})}>
          <CommandButton command={command('project.open')} run={runCommand} />
          <CommandButton command={command('project.save')} run={runCommand} />
        </div>
        <ObjectList
          scene={scene}
          supportCount={(unit) => unitContacts(unit, built.get(unit.id)?.mesh).length}
          building={building}
          onSelect={onSelect}
          selectAllCommand={command('objects.selectAll')}
          deleteCommand={command('objects.delete')}
          locked={locked('objects')}
          run={runCommand}
        />
        <PlatePanel cases={scene.units.length} locked={locked('objects')} onArrange={plate.arrange} />
        <section {...(locked('transform') ? { inert: '' } : {})}>
          <h3>{t('Transform')}</h3>
          <Segmented value={gizmoMode} onChange={setGizmoMode} disabled={!command('transform.move').enabled} options={([['none', 'transform.select'], ['translate', 'transform.move'], ['rotate', 'transform.rotate']] as const).map(([value, id]) => {
            const { label, hint: text, shortcut } = command(id);
            return { value, label: t(label), hint: text, ...(shortcut ? { shortcut } : {}) };
          })} />
          {/*
            LAY FLAT (owner, 2026-11-30: "detect largest face as bottom"): the active model onto its largest flat face,
            by the engine's flat-base graph (`src/anyModel/`). A plain key beside the gizmo, because it is the same kind
            of act - a turn - and one Undo puts it back. ABSENT, not greyed, with no model to turn: a greyed button here
            would have to come from the command registry to say why (`hints.test.ts`), and "select a model" is already
            what the whole Transform panel says.
          */}
          {/*
            THE FACE IS SHOWN BEFORE THE TURN (round 33, A): pointing at the key, or reaching it with the keyboard, tints
            the face it will put down on the model, from the same engine answer the click then uses.
          */}
          {activeUnit ? <button type="button" className="lay-flat" data-ui="transform-lay-flat"
            title={t('Turn the model onto its largest flat face, so that face sits on the plate.')}
            onPointerEnter={() => previewLayFlat(activeUnit.id)} onPointerLeave={endLayFlatPreview}
            onFocus={() => previewLayFlat(activeUnit.id)} onBlur={endLayFlatPreview}
            onClick={() => void layFlat(activeUnit.id)}>{t('Lay flat')}</button> : null}
        </section>
        <section {...(locked('supports') ? { inert: '' } : {})}>
          <h3>{t('Supports for {scope}', { scope: scopeLabel })}</h3>
          <CommandButton command={command('supports.generate')} run={runCommand} {...(scopeGenerated ? { className: scopePending ? 'regen attention' : 'regen' } : {})} />
          <CommandButton command={command('supports.clearManual')} run={runCommand} />
          <CommandButton command={command('supports.remove')} run={runCommand} />
        </section>
        <ModeSections ui={ui} run={runCommand} zones={activeUnit?.zones.length} />
        <section className="support-check" {...(locked('check') ? { inert: '' } : {})}>
          <h3>{t('Check supports')}</h3>
          <CommandButton command={command('check.run')} run={runCommand} />
          <ProblemList problems={listedProblems} outOfDate={outOfDate} rechecking={isRechecking} unitName={unitName} kindOf={unitKind} onShow={showProblem} onFix={fixProblem} />
          <p className="help">{t('Finds islands and overhangs no contact reaches, before you print.')}</p>
        </section>
      </aside> : null}
      <section
        className={`viewport${isDraggingOver ? ' viewport--dropping' : ''}${VIEWPORT_CLASS[press.kind]}${editMode === 'dental' && session.dentalStage === 'review' ? ' viewport--step3' : ''}`}
        onDragOver={(event) => { event.preventDefault(); setIsDraggingOver(onBench(sessionRef.current) || acceptsDentalDrop(sessionRef.current)); }}
        onDragLeave={(event) => { if (event.currentTarget === event.target) setIsDraggingOver(false); }}
        onDrop={dropImport}
      >
        {/* The 3D view is the likeliest thing to throw and the costliest to lose: a GL context loss
            or a render-time error used to unmount the whole tree (MIXO-04). Its own boundary keeps
            the panels, and so the Save command, alive. */}
        <PanelBoundary name="viewport">
        <Viewport
          scene={scene}
          supportMeshes={orienting ? NO_SUPPORT_MESHES : supportMeshes}
          {...(shownPreview ? { dentalTips: { unitId: shownPreview.unitId, points: areaContacts } }
            : stepOneUnit && stepOneTips ? { dentalTips: { unitId: stepOneUnit.id, points: stepOneTips } } : {})}
          {...(// A denture's six named sides on its Step 1 (WORKBENCH-TABS-PLAN C2): what Flip front / Flip teeth side turn.
            editMode === 'dental' && session.dentalStage === 'aligner' && denture.active && denture.orient.sides ? { sideLabels: denture.orient.sides } : {})}
          {...(inArea ? { dentalArea: true } : {})}
          {...(// Step 1, and Edit rim, which shows a detected area's edge (docs/EDIT-WORKFLOW-PLAN.md R5).
            editMode === 'dental' && (session.dentalStage === 'aligner' || session.dentalStage === 'rim') && heldArea
            ? { dentalAreaPreview: { unitId: heldArea.unitId, policy: heldArea.policy } }
            : {})}
          {...(inArea && activeUnit && areaRisks.length > 0 ? { dentalRisks: { unitId: activeUnit.id, risks: areaRisks } } : {})}
          {...(sceneAngle ? { printAngle: sceneAngle } : {})}
          onPickTip={onPickTip}
          gesture={canvasGesture(press)}
          gizmoMode={gizmoMode}
          rotationGizmo={orienting && free.free}
          {...(denture.active && activeUnit && session.dentalStage === 'review' && addOnTint ? { unitTint: { unitId: activeUnit.id, ...addOnTint } }
            // The face Lay flat will put down, see-through red: a preview under the pointer (mixo-app-style 3D marks).
            : !denture.active && layFlatPreview ? { unitTint: { ...layFlatPreview, colour: tokenCss('--red') } } : {})}
          {...(denture.active && activeUnit?.denture && editMode === 'dental' && session.dentalStage === 'review' ? { bubbleResolve: { unitId: activeUnit.id, resolvable: denture.supports.resolvable, onResolve: (point: UnresolvedPoint) => denture.supports.resolve(activeUnit.id, point) } } : {})}
          wireframe={wireframe}
          onSelect={onSelect}
          onTransform={onTransform}
          onAddContact={onAddContact}
          onRimPoint={onRimPoint}
          onRimPath={onRimPath}
          onRimSelect={onRimSelect}
          onRemoveContact={onRemoveContact}
          onErase={onErase}
          onEditMiss={onEditMiss}
          liveTool={liveTool}
          selection={selection}
          onToggleContact={onToggleContact}
          onMoveTip={onMoveTip}
          onMoveTipCancelled={onMoveTipCancelled}
          onPaint={onPaint}
          onZoneStroke={onZoneStroke}
          onDentalStroke={onDentalStroke}
          onNoBodies={onNoBodies}
          problems={shownProblems(session, listedProblems)}
          {...(added ? { added } : {})}
          {...(focus ? { focus } : {})}
          {...(viewRequest ? { viewRequest } : {})}
          tipsView={tipsOnly.shown}
          onBelowPlate={onBelowPlate}
          {...(activeUnit && debugShown.length + (denture.orient.tipLayers?.layers.length ?? 0) > 0 ? { debugLayers: { unitId: activeUnit.id, layers: [...debugShown, ...(denture.orient.tipLayers?.unitId === activeUnit.id ? denture.orient.tipLayers.layers : [])] } } : {})}
        />
        </PanelBoundary>
        {activeUnit && session.mode === 'dental' && session.dentalProfile ? <DebugSection open={debug.open} onOpenChange={debug.setOpen} status={debug.status} layers={debug.layers} visible={debug.visible} onToggle={debug.toggle} {...(stepOneAngle ? { angle: stepOneAngle } : {})} /> : null}
        {orienting ? null : (
          <div className="viewport-view" role="group" aria-label={t('View')}>
            {/* Forced by zones, the button stays focusable (its hint says why) but does nothing. */}
            <button aria-pressed={tipsOnly.shown} aria-disabled={tipsOnly.forced} onClick={() => setTips((state) => tipsPress(state, tipsContext))} {...hint(tipsOnly.hint)}>{t('Tips only')}</button>
            <CommandButton command={command('view.fit')} run={runCommand} />
            <CommandButton command={command('view.bottom')} run={runCommand} />
          </div>
        )}
        <CirclePreview gesture={canvasGesture(press)} />
        {isDraggingOver && <div className="viewport-drop-overlay">{t('Drop to import')}</div>}
        {/* The legend is DOM: it is a sibling of the canvas, never a child of it - everything inside the
            r3f Canvas has to be a THREE object. */}
        {editMode === 'dental' && (session.dentalStage === 'aligner' || session.dentalStage === 'rim' || session.dentalStage === 'area' || session.dentalStage === 'review')
          ? <SceneLegend rows={legendRows({ stage: session.dentalStage, areaPreview: Boolean(heldArea), tips: Boolean(stepOneTips) })} /> : null}
        <PanelBoundary name="jobs"><JobActivityPanel stagedBar={stagedJobBar} /></PanelBoundary>
        {/* The area detector is ONE call into the core: it reports a start and an end and nothing between,
            so this one paces and shows no number. See src/components/SceneProgress.tsx. */}
        {dentalFlow.detectingArea ? <Progress type="step" label={t('Detecting the support area')} />
          : stepOnePlacing ? <Progress type="step" label={t('Placing the supports this angle needs')} /> : null}
        <div className="undo-toast-region" role="status" aria-live="polite">
          {toast && <UndoToast key={toast.id} toast={toast} onUndo={undoToastAction} onClose={closeToast} />}
          {doneHint !== undefined && onBench({ mode: editMode }) && <div className="dental-done" role="status">
            <span>{plural(doneHint, kindText('{n} aligner finished and ready on the plate. Export STL (right panel) or Save project to keep your work.', jobKindOf(session.dentalProfile)), kindText('{n} aligners finished and ready on the plate. Export STL (right panel) or Save project to keep your work.', jobKindOf(session.dentalProfile)))}</span>
            <button type="button" onClick={() => setDoneHint(undefined)} {...hint('Close this note')}>{t('Dismiss')}</button>
          </div>}
        </div>
        {press.kind === 'none' ? <>
          <div className="viewport-object-status">{activeUnit ? activeUnit.name : t('Nothing selected')}</div>
          <div className="viewport-note">{t('Millimetres. Build plate at zero.')}</div>
        </> : press.kind === 'zones'
          ? <ZonesBar brush={press.brush} unitName={activeUnit?.name} belowPlate={tips.below} hidden={zonesHidden} ui={ui} send={send} run={runCommand} />
          : press.kind === 'dental-aligner' || press.kind === 'dental-rim' || press.kind === 'dental-area' || press.kind === 'dental-review' ? <DentalBar gesture={press} lang={lang} onClose={closeStep} selectedName={activeUnit && !session.dentalFinished.includes(activeUnit.id) ? activeUnit.name : undefined} onFiles={(files) => void importFiles(files)} onUseSelected={useSelectedAligner} unitName={activeUnit?.name} ui={ui} tipCount={dentalPreview ? areaContacts.length : 0} risks={areaRisks} onShowRisk={(risk) => activeUnit && showProblem({ unitId: activeUnit.id, position: risk.position, area: 0 })} previewStatus={dentalPreviewState.kind} reviewReady={ui.dentalReviewReady ?? false} review={dentalReview} clickReach={{ value: activeSettings.eraseRadius, onChange: (value, edit) => onSettingChange('eraseRadius', value, edit) }} tuning={dentalTuning.tuning} tuningLimits={dentalTuning.limits} tuningBusy={dentalTuning.busy} tuningError={dentalTuning.error} tuningFixed={!dentalTuning.tunable} onTuningChange={dentalTuning.change} tilt={orientFlow.tilt?.unitId === activeUnit?.id ? orientFlow.tilt : undefined} onTilt={orientFlow.chooseTilt} free={dentalFree} {...(session.dentalEditing ? {} : { restore: { can: stepRestorable, run: restoreStep } })} orientExtra={denture.active ? <LiveTipSummary counts={denture.orient.counts} /> : undefined} areaExtra={denture.active ? undefined : <PartsList kind="aligner" parts={placementParts(dentalPreview?.result)} />} dentureReview={denture.active && activeUnit?.denture ? { mesh: currentBuild(activeUnit, heldBuilds.get(activeUnit.id)), options: activeUnit.denture.options, onOptions: (options) => denture.supports.setOptions(activeUnit.id, options) } : undefined} send={send} run={runCommand} />
          : <EditBar gesture={press} unitName={activeUnit?.name} ui={ui} clickReach={{ value: activeSettings.eraseRadius, onChange: (value, edit) => onSettingChange('eraseRadius', value, edit) }} send={send} run={runCommand} />}
      </section>
      {editMode !== 'dental' ? <aside className="panel right" onClick={blockedClick('right')}>
        {lockNoteOf('right')}
        {!activeUnit && <p className="help">{t('Select an object to edit its settings. Changes apply to every selected object.')}</p>}
        <PanelBoundary name="settings">
        <SettingsPanel
          settings={activeSettings}
          shape={{ selected: selectedIds.length, ...shapeRegion, onChange: onShapeChange, run: runCommand, band: activeUnit && <ShapeBand supports={bandCounts.supports} customised={bandCounts.customised} ui={ui} run={runCommand} /> }}
          ui={ui}
          scope={activeUnit ? `${activeUnit.name}${selectedCount > 1 ? ` ${t('and {n} more', { n: selectedCount - 1 })}` : ''}` : t('Nothing selected')}
          deferPlacement={editMode === 'edit'}
          placementPending={!generating && !regenQueued && Boolean(activeUnit && placementPending(activeUnit))}
          autoLabel={activeIndex >= 0 ? labelForIndex(activeIndex) : 'A'}
          disabled={!activeUnit}
          locked={locked('settings')}
          onChange={onSettingChange}
          onCancelEdit={cancelEdit}
          onPreset={(preset) => changeSettings((settings) => applyPreset(preset, settings), false)}
          onRoofMode={(mode) => changeSettings((settings) => setRoofMode(settings, mode), false)}
        />
        </PanelBoundary>
        <section className="export" {...(locked('export') ? { inert: '' } : {})}>
          <h3>{t('Export STL')}</h3>
          {EXPORT_IDS.map((id) => <CommandButton key={id} command={command(id)} run={runCommand} />)}
          <p className="help">{t('Exports match the viewport at full resolution. Source models are never changed.')}</p>
        </section>
      </aside> : null}
    </section>
    </>}
    {/* A band under the first page, an overlay on the scene once the workspace is up (src/styles.css). */}
    <footer className={startScreen === null ? 'on-scene' : undefined}>
      <span>{plural(scene.units.length, '1 object', '{n} objects')}</span>
      {activeUnit && <span>{t('{n} triangles', { n: (activeUnit.source.indices.length / 3).toLocaleString() })}</span>}
      {contactCounts && <span className={building(activeUnit!) ? 'building' : undefined} aria-busy={building(activeUnit!) || undefined} {...hint('Automatic supports you removed by hand. Clear manual edits brings them back')}>{t('{auto} automatic, {manual} manual, {removed} removed', contactCounts)}</span>}
      {/* Announced to screen readers, so errors and step results are heard too. */}
      {/* The overlay cuts the status to one line (src/styles.css), so the whole message is its hover text: a refusal
          longer than the room left must still be readable in full. */}
      <strong role="status" aria-live="polite" title={statusText}>{statusText}</strong>
      <button type="button" className="link-button" onClick={() => setTermsOpen(true)} {...hint('Read the terms of use')}>{t('Terms')}</button>
    </footer>
    {termsOpen && <TermsDialog lang={lang} onClose={() => setTermsOpen(false)} />}
  </main>;
}
