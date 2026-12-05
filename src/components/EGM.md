# View layer and app hooks (`src/components`)

## Overview

The view layer: panels, bars, screens, the two viewport roots, and the hooks (`use*.ts`) lifted out of `src/App.tsx` that own one app job each
(import, export, project file, support builds, support checks, regenerate, dental Steps 1-2 orchestration). Components render and report
presses; hooks hold state, call workers and write the status line. `src/App.tsx` is the composition root that wires them. three.js is
allowed here and, per `src/threeBoundary.test.ts`, almost nowhere else. The human `README.md` (category/type recipe, step vocabulary, refusal-said-twice
rule) is legacy input and is unchanged. Child: [`./viewport/EGM.md`](./viewport/EGM.md) (3D view), which in turn links [`./viewport/babylon/EGM.md`](./viewport/babylon/EGM.md).

## Interface

- Viewport roots: default `ObjectViewport` (`ObjectViewport.tsx:99`; also `gizmoShown` `:35`, `transformFromObject` `:41`, `acceptModelFile` `:22`) and `BabylonObjectViewport` (`BabylonObjectViewport.tsx:124`). Both take `ObjectViewportProps` from `viewport/types.ts`.
- Hooks, each `useX(host) => values` taking an explicit host of refs/setters: `useImportFiles` (`useImportFiles.ts:94`), `useExport` (`useExport.ts:26`), `useProjectFile` (`useProjectFile.ts:25`; `saveOutcome` `:132`),
  `useSupportBuilds` (`useSupportBuilds.ts:55`), `useSupportChecks` (`useSupportChecks.ts:54`; `UnitProblem` `:26`, `UnitProblems` `:33`), `useFixSpot` (`useFixSpot.ts:22`), `useRegenerate` (`useRegenerate.ts:27`),
  `usePlateArrange` (`usePlateArrange.ts:33`), `useDentalFlow` (`useDentalFlow.ts:63`; `DentalTiltState` `:22`, `tiltCount` `:28`), `useDentalPreview` (`useDentalPreview.ts:42`), `useDentalTuning` (`useDentalTuning.ts:25`),
  `useAreaRisks` (`useAreaRisks.ts:21`), `useFreeTransform` + `freeReducer` (`useFreeTransform.ts:31,18`), `useDebugLayers` (`useDebugLayers.ts:75`).
- Pure helpers: `exportBatches` (`exportBatches.ts:46`), `exportRefusalText` / `exportPartialText` / `storedExportOutcome` (`exportOutcomeText.ts:64,85,116`), `QueueSkips` (`queueSkips.ts:10`),
  `dropAction` / `isModelFile` (`startDrop.ts:52,45`), `openProjectFile(file, host, modelsIgnored)` (`openProject.ts:25`), `seedDentalPlacement` / `seededDentalPlacement` (`dentalPlacementSeed.ts:19,24`),
  `problemText` / `hasNoFix` (`problemText.ts:14,65`), `purposeCategories` / `CATEGORY_TABLE` / `categoryOf` / `typeBadge` (`purposes.ts:97,65,117,174`), `RUNTIME`, `triangleCount`, `isAbort`, `SetStatus` (`appShared.ts:6-13`), `hint` (`hint.ts:8`), `formatTime`.
- Screens and bars: `StartScreen` (`StartScreen.tsx:44`), `DentalBar` (`DentalBar.tsx:49`), `OrientationBar` (`OrientationBar.tsx:37`), `EditBar` / `EditTools` (`EditBar.tsx:74,134`; `toolChoiceOf` `:32`), `EditEnds`, `ZonesBar`, `SurfaceBrushBar`, `ModeEntry`, `DentalSteps` (`DentalAlignerPrompt`, `PrintAngleField`),
  `DentalReviewBlocks` (`DentalReview`, `reviewNotes`, blocks `:160-301`), `SettingsPanel` (`SettingsPanel.tsx:242`), `ObjectList`, `PlatePanel`, `ProblemList`, `ReviewSummary`, `SceneLegend`, `EarlierChoices`, `ShapeBand`, `DebugSection`, `JobActivityPanel` (`JobActivity.tsx:103`).
- Primitives: `Panel`, `Field`, `NumberField`, `RangeField`, `Segmented`, `CommandButton` (`CommandButton.tsx:12`), `ConfirmModal`, `UndoToast`, `TermsDialog`, `LanguageSelect`, `KeyCaps`, `BrandLogo`, `RestoreStepButton`, `PurposeSelect`/`PurposeMenu`/`PurposeKeys`.
- Boundary: `PanelBoundary` (`PanelBoundary.tsx:29`, class with `getDerivedStateFromError` `:32` and `componentDidCatch` `:36`).

## Invariants

- three.js stays in the view layer; the single exception is `src/state/import.ts` (`threeBoundary.test.ts` `LOADER_EXCEPTIONS`).
- A hook takes setters/refs and does not own state that App or other hooks read widely: `useSupportBuilds` does not own `built`/`failedBuilds` (`useSupportBuilds.ts:19-24`).
- Late results are dropped when the scene moved on: `requested.current.get(id)?.unit !== unit` check (`useSupportBuilds.ts:28`); `useRegenerate` per-unit epochs (`useRegenerate.ts:55`); `useAreaRisks` shows only the unit version it checked.
- One import plate ledger per app, module-level `PLATE = new PlateLedger()` (`useImportFiles.ts:39`), so two drops in flight count each other.
- A refusal is said twice, to the status line and to the job activity list: `listBudgetRefusal` (`useImportFiles.ts:61`, called `:226`) and `useExport` `sayOutcome`; failed rows are never dropped by `JobActivity.view` (`JobActivity.tsx:112`, `:60`).
- Export is one file at a time, with only that file's jobs; a file with no job is dropped (`exportBatches.ts:46`); supports built before a rotation are refused before the job (`useExport.ts` stale gate).
- Discard cancels one unit's queued rebuild, never the whole queue: `QueueSkips.take` (`queueSkips.ts:10-35`).
- Project save only reports saved when written through the save dialog (`saveOutcome` `useProjectFile.ts:132`; dialog gated by `!navigator.webdriver` `:17`).
- One category has one row in `CATEGORY_TABLE` (`purposes.ts:65`) typed `Record<TypeCategory, ...>`, so a missing row fails the build; `purposes.test.ts` guards icon file and translation.
- `ConfirmModal` is a native `<dialog>` with `showModal()` (`ConfirmModal.tsx`); a panel crash costs one panel (`PanelBoundary` renders a named sentence, not `null`).
- Every control carries a stable `data-ui` name (`Field.tsx:15`, `CommandButton.tsx:22`).
- An opened project never replaces a plate under a mode that started while the file was read (`openProject.ts:30-32`).

## Side Effects

- Worker calls: analysis (`AnalysisClient` in `useDentalFlow`, `useRegenerate`, `useAreaRisks`, `useDentalPreview`, `useDentalTuning`), import worker (`useImportFiles`), support-mesh and export workers (`useSupportBuilds`, `useExport`), project worker (`createProjectWorker`, `useProjectFile.ts:11`), denture worker (`useSupportChecks`, `useSupportBuilds`).
- Dispatches `SceneCommand`s (history steps) and `send(SessionEvent)` to the edit session; writes the status line (`setStatus`, `setStatusMessage`); begins/ends rows on `jobActivity` (`useImportFiles`, `useExport`, `useProjectFile`).
- Browser I/O: file picker and `showSaveFilePicker` (`useProjectFile.ts:17,80`), downloads for each exported STL (`useExport`), drag-and-drop reads (`StartScreen`, `useImportFiles`), `localStorage` key `mixodental.debugOpen` (`useDebugLayers.ts:13`), `beforeunload` leave prompt armed by `dirty` (`useProjectFile`).
- Timers: debounces (`useSupportBuilds` settle delay, `useAreaRisks` `AREA_RISK_DELAY_MS = 500` `:8`, support re-check 600 ms), module-level seed `WeakMap` (`dentalPlacementSeed.ts`).
- Module-level state: `PLATE` ledger (`useImportFiles.ts:39`), `seeds` WeakMap (`dentalPlacementSeed.ts`), `jobActivity` singleton.

## Cross-Module Interactions

- Depends on: `src/state/*` (`PrintScene`, `PrintUnit`, `SceneCommand`, `projectFile`, `import`, `meshExtras`, `revisions`, `runtime`), `src/workers/*` (clients, `jobErrors`), `src/dental/*` (stages, flow, session, area risk), `src/denture/*` (job kind, `keptBuild`, `dentureSpots`, `dentureClient`), `src/plate/*` (`releasedBuild`, `buildViews`), `src/supports/*` (`buriedCache`, `tipMove`), `src/items/*` (`dropGrain`, `refusalOf`, `rowState`), `src/recipes/supportRecipe`, `src/i18n`, `src/ui/*` (`renderer`, `tokenColour`, `Art`), `src/core/*` (`plateLedger`, `import/estimate`, `surfacePath`).
- Depends on: vendored `@mixo-geocore/host/*` (budget, supports, dental, workers/jobActivity, state/transform) and `@mixo-geocore/editing/*` (commands, session, check, pick, project, status, toast).
- Used by: `src/App.tsx` (imports every hook and most components; `App.tsx:40,193`), `src/dental/{area,rim,supports}/*` and `src/denture/{parts,progress,settings,steps,useDentureJob}` (`Panel`, `Field`, `RangeField`, `CommandButton`, `DentalSteps`, `DentalReviewBlocks`, `useDentalFlow`, `appShared`), `src/items/*` (viewport rig, `StartScreen` drop rule), `src/recipes/SupportSettingsWindow.tsx`, `src/supports/useSupportEdits.ts`, `src/plate/buildViews.ts`, `src/kit/Catalogue.tsx`, `src/ui/iconCatalogue.ts`.
- Shared state / events: scene via `sceneRef` (a ref to the reducer scene) and `dispatch(SceneCommand)`; `sessionRef` / `send` for the edit session; `built`/`failedBuilds` maps owned by `App.tsx` and passed to `useSupportBuilds`, `useSupportChecks`, `useFixSpot`, `useExport` (typed `BuiltSupports`); `jobActivity` (host singleton) for the job list; no window globals found in the files read, but `scripts/walk.mjs` uses fault-injection hooks (e.g. `__faultJobKind`, named in its history) that live outside this folder.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| App picks the viewport once at module load | IMPLEMENTED | `App.tsx:193` |
| `SettingsPanel` has no dead `dentalMode` variant | IMPLEMENTED | zero matches of `dentalMode` in `SettingsPanel.tsx` |
| Build plate retired, `PlateOutline` kept unwired | IMPLEMENTED | `PlatePanel.tsx:3-11`, `usePlateArrange.ts:5-22`; `App.tsx` passes no `plate=` |
| Refusals reach the job list, not only the status line | IMPLEMENTED (import), IMPLEMENTED (export) | `useImportFiles.ts:61,226`; `useExport.ts` `sayOutcome` + `exportOutcomeText.ts:45` |
| Walk has fixed `EXPECTED_CHECKS` (`viewport/README.md` says 186) | DIVERGES | `scripts/walk.mjs:6046` is 235; `viewport/README.md` still says 186 |
| `useDentalFlow` takes the same recipe as the queue (`recipeFor`) | INTENDED | `useDentalFlow.ts` host comment; consumer `dental/stages.ts` not read |
| Hooks hand back less than they take (no hubs) | ASSUMED | `useSupportBuilds.ts:19-24` argues it; no test enforces it |
| `useFixSpot` is called only from `useSupportChecks` | IMPLEMENTED (for this folder) | call at `useSupportChecks.ts:97`; `App.tsx` has no `useFixSpot` match |
| One panel's crash keeps others mounted | INTENDED | `PanelBoundary.tsx`; test `PanelBoundary.test.*` not read |
| Category row cannot be missing icon/translation | INTENDED | README names `purposes.test.ts`; test not read |
| `ObjectViewport.tsx` and `BabylonObjectViewport.tsx` are ~1000-line files | IMPLEMENTED (debt) | `BabylonObjectViewport.tsx` 1056 lines; `useDentalFlow.ts` 456; the repo rule names >600 lines as debt, no cut written in this folder for the Babylon root |

## Open Questions

- `BabylonObjectViewport.tsx` (1056 lines) has no written next cut here; its header at `:74` also still says two visuals are undrawn while it imports both (`:21,24`).
- `useImportFiles.ts` (~20 KB) and `useDentalFlow.ts` (30 KB) carry several jobs (read/estimate/refuse/place/status): which is the next extraction (a second consumer, not size, is the repo's trigger)?
- The three-repo question of `PanelBoundary` vs the sibling app's `PanelErrorBoundary` (renders `null`): intended to stay different, nothing links them.

## Verification

- Run: `npx vitest run src/components` (48 test files here and below), e.g. `npx vitest run src/components/purposes.test.ts src/threeBoundary.test.ts`.
- Full gate (from repo `CLAUDE.md`): `npm run vendor:check && npm test && npm run screens && npm run build && npm run perf:check && npm run walk`, then `npm run commits:check`.
