# mixoDental Blueprint (`src/`)

Reverse-engineered on 2026-12-05 by `egm-bootstrap` from the code at `9bbd40c8` and that day's audit fixes. Revised twice
the same day after Goldfish reviews (`docs/egm/`). It describes what the code **does**, and keeps that apart from what
docs and comments **intend** and what the design **assumes**. Nothing here endorses a decision because it exists. The 42
child contracts (`*/EGM.md`) carry the per-folder detail. The human `README.md` files are the authors' notes and are not
changed.

**Status words.** Every row of a status table carries exactly one of these:

- **IMPLEMENTED**: seen in code. The Evidence cell says when a test also guards it.
- **INTENDED**: stated in docs or comments, not seen enforced.
- **ASSUMED**: no single check enforces it; it holds by convention or by each caller.
- **DIVERGES**: intent and code disagree, or the code is kept against its own stated reason.

**Line numbers** point to the evidence. They go out of date sooner than the text, so when the two disagree, the text is
the claim and the line number is the lead to re-find.

**How this root maps to the child template.** The root's System Overview and Local Interface are a child's Overview and
Interface; its Global Invariants table is a child's "Implemented vs Intended vs Assumed"; Global Side Effects and System
Verification are a child's Side Effects and Verification.

## Terms

| Term | Meaning here |
|---|---|
| unit | one imported model in the scene (`PrintUnit`, `state/project.ts`) |
| scene | all units and their work, the one undoable state (`PrintScene`) |
| deck, card | the Items page; one card per unit and per refused file |
| type | what a unit is: a saved type file (an aligner, retainer or denture type) or **Any model** (no type: any other object). In code a unit's type is its *purpose* (`unitPurposes`) or its *profile* (`dentalProfile`); "printer profile" is unrelated |
| door | any control that opens a card (the card's key, the enlarged view, Start, a stage mark). `items/stageDoor.ts` is the rule for stage marks only |
| stage mark | the per-step marker on a card; pressing one opens that step |
| Prepare, Edit | the guided steps of a card without supports (Prepare), and the one screen for a card that has them (Edit: no step number, no Back or Next, ends in Done or Discard changes; `dental/dentalSession.ts:216-221`. Done, and only Done, takes the card off "review needed" once its review is ready - UX sweep D1) |
| detour | a side trip from Edit (Edit rim, the support area) that ends in Cancel or Done and returns to Edit |
| realm | one JavaScript context with its own wasm engine: the main thread, or one worker |
| engine slot | an engine input held in a module-level variable of one realm and set by a setter rather than passed per call: the zone graph, the orient graph, the denture drawn rim and flip |
| plate | the old build-plate feature (retired). "Plate ledger" and `PlateLedger` survive as the name of the import memory quota |
| walk | `npm run walk` (`scripts/walk.mjs`), the browser end-to-end check; `h0`, `i1` and the like are its check ids |
| cia MD-nn, UX register | findings of `docs/audits/cia-audit-report-2026-12-05.md` and rows of `docs/UX-SWEEP-2026-12-05.md` |
| r3f | react-three-fiber, the React wrapper the three.js viewport is built on |

## System Overview

**What it is.** A browser-only tool (React 18; three.js today, moving to Babylon.js, see G9) that takes dental scans,
orients each for resin printing, decides where supports may grow, generates and edits the supports, and writes printable
STL. A whole case can be saved as one `.mixodental` file. There is **no server and no autosave**: the scene lives in one
reducer in memory (`App.tsx:196`). Some of what the operator said lives beside it, outside history and the file (see "App
state outside history").

**The vendored engine package holds three bodies, not one.** `vendor/mixo-geocore` is vendored as built, imported as
`@mixo-geocore/...`, and its hash is checked by `npm run vendor:check`:

1. the Rust/wasm **geometry**: STL parsing, welding, orientation, support placement and building, checks, picking;
2. the **domain rules in TypeScript**: about 31 modules in `host/dental/` (aligner profiles, dental policy, placement,
   denture policy, the orient and zone graphs, dental orientation) plus `host/supports/` and `host/core/`. 129 files in
   `src/` import `@mixo-geocore/host/dental/`;
3. the **UI state machine and worker host**: the 38 modules of `editing/` (the session reducer `reduceSession`, the
   command registry with `resolve`, `keyAction`, panel locks, `sessionStatus` and the undo toast, and the edit-mode
   registry `registerEditMode`), and in `host/workers/` and `host/core/jobGate.ts` the worker host (`WorkerTask`,
   `serveTask`, `SupportMeshClient`, `TriangleGate`). App imports these at `App.tsx:112-151`.

**What this repo adds to body 3, and how.** It extends the vendored state machine from `src/`: `declare module`
augmentation adds about 26 command ids and about 17 `UiState` fields (`dental/dentalSession.ts:238-292`), command tables
are registered from `src/` (`dental/dentalCommands.ts:73`, `denture/state/dentureCommands.ts:13,25`), and the dental mode
is registered from `src/` (`dental/editingMode.ts:39`). So new commands, fields and modes need **no** engine change; only a
change to the generic reducer or registry contracts does. The registration must run before the first session is made, and
nothing enforces that except import order: `main.tsx:3` and the vitest `setupFiles` (`vite.config.ts:41`).

**What this repo owns:** the scene and its reducer, the screens, the worker clients, the order of the steps, and which
engine call a step makes. The placement and orientation policy itself is vendored (body 2).

**The shape of the app, as five folder groups.** Groups are not layers: state hooks sit in Flows, flow hooks sit in View,
and the Shell's `i18n.ts` imports Flows (`i18n.ts:9`). The only boundary a test enforces is three.js
(`threeBoundary.test.ts`). The links to every child contract are in "Subdirectories".

| Group | Folders | Its job |
|---|---|---|
| Shell | `App.tsx`, `main.tsx`, `rescue.ts`, `i18n.ts` | boot, one scene history, one session, the command switch, every feature hook, and much flow state |
| State | `state`, `core`, `plate`, `recipes`, `config` | the serialisable scene and its reducer, the project file, conventions, build views, saved setting sets |
| Flows | `dental`, `denture`, `supports`, `autoGen`, `anyModel`, `dentalTypes`, `items`, `deck`, `scenes`, `bench` | what each step, card and edit means, and what it dispatches |
| View | `components` (with `viewport`, `viewport/babylon`), `ui`, `progress`, `locales` | panels, docks, the two 3D renderers, icons, theme, progress, translations |
| Off-thread | `workers`, `denture/engine` | five worker kinds around the engine (see Global Side Effects) |

Dev-only and test-only: `kit` (designer catalogue, `kit.html`), `goldens` (pipeline snapshots).

## Local Interface

The files directly in `src/`:

- **`App.tsx` (2,685 lines)**, `export default function App()` (`App.tsx:195`):
  - **Scene: the operator's work, undoable.** `useReducer(historyReducer, emptyScene, createSceneHistory)` (`:196`).
    `dispatch(command, edit?)` (`:201`) queues one history action. `sceneRef.current` is assigned during render (`:198`):
    see G18.
  - **Session: the screen, not undoable.** Kept out of history on purpose (Undo changes work, not the screen). Advanced
    by `send(event)` through `reduceSession` and the registered mode reducers. `send` writes `sessionRef.current = next`
    before `setSession` (`:267`), so session reads in the same tick are current.
  - **Undo floor.** Undo stops at `undoFloor`. When a mode starts, the floor is the scene at that moment (`:262`). In a
    dental step, the floor is the scene after the step's opening commands have rendered (`:250-251`, `:278-283`). The
    floor is ignored while the mode is `off` (`:284`).
  - **Commands.** `runCommand(id)` (`:1302`) is the one switch for every registry command (about 65 cases). Keys, buttons
    and the keydown handler (`:2137-2162`) all reach it. `ui: UiState` (`:1868`, about 50 fields) is built during render
    and feeds `resolve(id, ui)`, which gives each command its enabled state, label and reason.
  - **Features.** About 20 hooks: import, export, project file, support builds and checks, regenerate, dental flow and
    preview, area painting, rim drawing, support edits, batch detect, thumbnails, auto-gen, recipes, lay flat, auto check,
    free transform, plate arrange, and the denture job. Each receives some of `sceneRef`, `sessionRef`, `dispatch` and
    `send`, never a slice of them.
  - **Screens.** `startScreen` is `'drop'`, `'items'`, `'file'` or none (`:218`). The deck, viewport, jobs and settings
    panels each sit in a `PanelBoundary` (`components/PanelBoundary.tsx:29`; `App.tsx:2315,2558,2624,2647`), so one
    panel's crash does not take the app.
- **`main.tsx`**: imports `./dental/editingMode` and `./workers/engineSource` for their side effects first (`:3-4`), clears
  `window.__mixoBootTimer` (`:33`), runs `startTheme()`, `hasWebGL2()` and `typesReady()`, and renders `App` inside
  `StrictMode` and `AppBoundary` (`:82`). Otherwise it shows a stop screen: no WebGL2, or the engine failed.
- **`AppBoundary.tsx`**: the whole-app error boundary. On a crash it offers Save when `rescue.ts` holds a saver.
- **`rescue.ts`**: a module variable, `publishSceneSave` / `sceneSave` (`:22`, `:27`). App publishes `saveProject` while
  the scene has units (`App.tsx:1000`).
- **`i18n.ts`**: `t`, `plural`, `Message`, `setLanguage`, `detectLanguage` (localStorage `mixodental.lang`). The English text
  is the key; the retainer lines are derived from the aligner lines by regex (`withRetainerLines`, `:95`).
- `productNaming.ts`, `glossary.ts`, `termsText.ts`: product words, the glossary checked by test, the terms page text.

### Modes and steps

| Mode (`session.mode`) | What it is | How it ends |
|---|---|---|
| `off` | the app at rest: the deck or a plain view (`bench`) | — |
| `edit` | the generic support editor (`EditBar`) | Done (`mode.exit`, also Esc) |
| `zones` | painting no-support zones (`ZonesBar`) | Done (`mode.exit`, also Esc) |
| `dental` | the aligner, retainer or denture steps (`DentalBar`) | Back to the files, the step card's x, Finish, or Discard changes in Edit. Esc runs `dental.back`, except in Edit, where it never means Done or Discard (`dental/editingMode.ts:113-129`) |

Dental stages (`DentalStage`, `dental/dentalSession.ts:20`) in Prepare order for an aligner or retainer: `rim` (Step 1,
only when no rim was found or the operator chose to draw one), `aligner` (orientation and print angle), `area` (where
supports may grow), `review` (the supports). A denture has no `rim` stage; its print angle is Step 1. Auto-gen runs
orientation, area and supports without the screens.

### App state outside history

What App holds beside the scene history, and whether Undo or the project file carries it.

| State | Kind | Undo | Project file |
|---|---|---|---|
| `built`, `failedBuilds` (support builds per unit) | `useState` maps | no, rebuilt from the scene | no, rebuilt on open |
| `unitPurposes` (the type named this sitting) | `useState` map (`:235`) | no | no (note 1) |
| `undoFloor`, `stepFloorDue`, detour snapshots | refs | they bound Undo | no |
| `added` (the held add ring and its outcome) | one `useState` value (`:338`) | no | no |
| `refusedFiles`, batch-detection and auto-gen card maps | `useState` | no | no |
| asks: `backAsk`, `discardAsk`, `rimBackAsk`, `angleAsk` (booleans), `removeAsk` (the unit to remove) | separate `useState` (`:305-329`) | no | no |
| `stageAfter`, `exportAfter`, `generateAfter` (act after the next render) | `useState` (`:1692`, `:1718`, `:1733`) | no | no |

Note 1: a unit that has work done under a type keeps that type from its work (`items/rowPurpose.ts:23-29`). Only a unit
with no such work loses its type on save, or keeps an old one after Undo.

## Subdirectories & System Boundaries

- [anyModel](./anyModel/EGM.md): lays an Any model on its largest flat face through the engine's flat-base graph, with a
  hover preview. The turn and its marker are one Undo.
- [autoGen](./autoGen/EGM.md): unattended Steps 1–3 for a card, one card at a time, on its own copy of the scene.
- [bench](./bench/EGM.md): names the app at rest (mode `off`) and pins its three properties. `BENCH_REGIONS.place` is read
  by no code.
- [components](./components/EGM.md): the view layer and the `use*` hooks lifted out of App, one job each.
  - [viewport](./components/viewport/EGM.md): both renderers, the `ViewportPort` seam, the renderer-free click, drag and
    brush rules.
  - [viewport/babylon](./components/viewport/babylon/EGM.md): Babylon adapters only; their sole importer is
    `BabylonObjectViewport.tsx`.
- [config](./config/EGM.md): `printers.json`, dormant.
- [core](./core/EGM.md): conventions, the left-handed mirror, the import memory ledger.
  - [core/import](./core/import/EGM.md): header classification and triangle estimates before parsing.
  - [core/surfacePath](./core/surfacePath/EGM.md): paths of anchors on a surface (the rim's geometry).
- [deck](./deck/EGM.md): the job tally and the one sentence under the cards.
- [dental](./dental/EGM.md): the aligner and retainer steps as a registered edit mode: session types, reducer, predicates,
  button registry.
  - Children: [area](./dental/area/EGM.md), [rim](./dental/rim/EGM.md), [supports](./dental/supports/EGM.md),
    [editing](./dental/editing/EGM.md) (test fixtures).
- [dentalTypes](./dentalTypes/EGM.md): discovers, validates and registers the saved type files per realm; owns type rules,
  graphs and app defaults.
- [denture](./denture/EGM.md): the denture workflow, with its own worker, steps, check, parts, progress, settings, state.
  - Children: [check](./denture/check/EGM.md), [engine](./denture/engine/EGM.md), [parts](./denture/parts/EGM.md),
    [progress](./denture/progress/EGM.md), [settings](./denture/settings/EGM.md), [state](./denture/state/EGM.md),
    [steps](./denture/steps/EGM.md) ([orient](./denture/steps/orient/EGM.md), [start](./denture/steps/start/EGM.md),
    [supports](./denture/steps/supports/EGM.md)).
- [goldens](./goldens/EGM.md): snapshot tests of the whole support pipeline; production code never imports it.
- [items](./items/EGM.md): the deck, batch orientation, thumbnails, stage doors, and the open rule `openDoorOf`.
- [kit](./kit/EGM.md): the dev-only designer catalogue.
- [locales](./locales/EGM.md): ja and zh-Hant dictionaries keyed by the English text.
- [plate](./plate/EGM.md): build views (live), plus dormant plate packing and printer profiles.
- [progress](./progress/EGM.md): the three kinds of waiting and the one `Progress` component.
- [recipes](./recipes/EGM.md): named support-setting sets in localStorage.
- [scenes](./scenes/EGM.md): the scene table (start, object, bench). Only `flowEndsAtExport` is read at runtime (G21).
- [state](./state/EGM.md): `PrintScene` / `PrintUnit`, `reduceScene`, `sceneNormalize`, history (100 steps), the project codec
  (`projectEncoding.ts`) and file (`projectFile.ts`).
- [supports](./supports/EGM.md): renderer-free meaning of support edits: tip move, selection to commands,
  `useSupportEdits`, add outcome.
  - [supports/unresolved](./supports/unresolved/EGM.md): tooltip text for unresolved points.
- [ui](./ui/EGM.md): Icon / Art, theme, token colours, renderer switch, small shared controls.
  - [ui/parts](./ui/parts/EGM.md): the print-angle dial.
- [workers](./workers/EGM.md): analysis, import and project worker clients and protocols; every worker is built in
  `factories.ts`.

## Cross-Module Interactions

The work moves through these paths.

1. **Import.** A dropped file is classified and estimated (`core/import`), then held against the import memory quota
   (`core/plateLedger`, one module-level ledger in `components/useImportFiles.ts`). STL is parsed and welded in the
   import worker. glTF is parsed on the main thread with three's `GLTFLoader` (`useImportFiles.ts:192-194`) and only
   welded in the worker (`:198`). The units are placed (`state/import`, `placeImportedUnits`) and dispatched.
2. **Deck to screen.** Each card is oriented in the background (`items/useBatchDetect`, one card at a time on the
   analysis pool). A door decides which screen a press opens; App's `startItem`, `openStage` or `onAnyOpen` then sets the
   session. The rule for which door a card has is `items/rowPurpose.ts` `openDoorOf`; each door applies it (G13).
3. **Aligner steps.** The dental session (`dental/dentalReducer`) moves through the stages in "Modes and steps". Each
   step writes scene commands (`rim/set`, `dental/set`, `dental/stamps/add`, `transform/set`). Supports are built
   off-thread (`components/useSupportBuilds`, the support-mesh worker), and the result is kept in App's `built` and
   `failedBuilds` maps. A build counts as current only while it belongs to the same unit object, compared by reference
   (`plate/buildViews.ts:36,90`). That rests on the reducer returning untouched units unchanged (ASSUMED); any pass that
   rebuilds units, such as opening a project, makes every build stale.
4. **Edits.** The viewports turn pointer input into meaning through shared rules (`supports/tipMove`,
   `components/viewport/clickOwner`, `dragSession`). `supports/useSupportEdits` dispatches the commands. The next build
   answers each add and each move (`supports/heldEdits` over geocore `editing/addOutcome`, reading the build's `leftOut`).
5. **Auto-gen.** `autoGen/useAutoGen` runs the editor's stage functions (`dental/stages.ts`) on its own copy of the
   scene, because `sceneRef` lags a dispatch (`useAutoGen.ts:174-190`). Each stage commits as one `batch` dispatch, so
   each card adds up to five steps to the operator's Undo history (`autoGen/pipeline.ts:168,186,241,254,277`; G4). Two
   events cancel a run: the card's type changes (`App.tsx:567`, `:621`) or the card is opened (`:1641`). A run also stops
   when `live()` finds that a newer run replaced it or its unit is gone. Other edits do not cancel it.
6. **Denture.** Its own job host (`denture/useDentureJob`) and serial worker (`denture/engine`), which sets every engine
   slot on every job (G14). It shares state with the rest in three ways: its builds go into App's `built` map through
   `useSupportBuilds` (`components/useSupportBuilds.ts:41-42,107`), about 25 files outside `denture/` import from it, and
   its rim step calls the engine on the main thread (`denture/steps/orient/useDentureRim.ts:87`).
7. **Leaving the browser.** STL export (`components/useExport`) writes one file at a time as a download link
   (`useExport.ts:139`) and refuses supports planted before a turn. The project file goes through
   `components/useProjectFile`, which calls `state/projectEncoding` and `state/projectFile`. `beforeunload` warns while
   the scene holds work no file holds, and `rescue.ts` offers a save on a crash.
8. **Engine realms.** The main thread and every worker load the engine and register the type files (`dentalTypes`,
   `typesReady`). Engine slots are per realm. Two conventions keep them right: the denture worker sets every slot before
   every job (G14); the analysis worker never sets them and reads the defaults, with `flatBase` alone setting and
   resetting the orient graph (G15).

## Concurrency and memory

The app is bounded by browser memory, so how many engine jobs run at once is a system concern. No single mechanism
limits all of them:

| Mechanism | Where | Covers |
|---|---|---|
| `HEAVY_JOBS`, one app-wide `TriangleGate(refusalLimit(RUNTIME))`: a job waits for admission until the triangles in flight fit under the runtime's limit | `App.tsx:182-183`, `:467-469` | the preview build, the export build, and six analysis job kinds: `place`, `dental-place`, `dental-region`, `dental-retune-place`, `dental-tilt-scan`, `dental-confirm-tilt` (`workers/analysisClient.ts:190`) |
| the import memory ledger | `components/useImportFiles.ts:39` (`core/plateLedger.ts`) | imports, until the scene shows the units |
| analysis worker pool, 1–3 workers (`floor(cores / 2)`) | `workers/analysisClient.ts:40-42` | placement, orientation, checks, flat base |
| batch orientation queue, one card at a time | `items/useBatchDetect.ts:26-33` | deck orientation, on top of the pool |
| auto-gen queue, one card at a time | `autoGen/useAutoGen.ts` | unattended Steps 1–3 |
| denture worker, serial | `denture/engine/dentureClient.ts:57` | denture jobs |

**Not admitted by `HEAVY_JOBS`:** `dental-orient` (batch orientation of up to 60 cards, `deckRig.ts:17`; Step 1;
auto-gen), flat base, checks, denture jobs, import, project read and write, and the main-thread rim call. Batch
orientation is the largest unattended load and is outside the gate.

**Timeouts:** analysis 10 min (`analysisClient.ts:37`), batch orientation 2 min (`useBatchDetect.ts:21`), import 5 min
(`importClient.ts:9`), denture 10 min (`dentureClient.ts:22`).

**Peak:** three analysis workers, the preview and export mesh workers, import, project, denture and the main thread: up to
nine engine instances at once. No measurement of that peak is recorded.

## Global Invariants

| Id | Claim | Status | Evidence |
|---|---|---|---|
| G1 | The App reducer is the only store of the operator's scene: no server, no autosave | IMPLEMENTED | `App.tsx:196`; `rescue.ts` header. What the operator said is not all in it: "App state outside history" |
| G2 | Each scene command is one Undo step, with three exceptions (note 2); history holds 100 steps; the session is not in history | IMPLEMENTED | `state/history.ts:18,44-55`; actions at `:102-111`; floors at `App.tsx:250-251,262,278-284` |
| G3 | A saved project reopens to the same scene | IMPLEMENTED | `state/projectEncoding.ts`; `state/projectFile.ts:18` (version 2), `:63-71` (gzip, note 3); walk `i1`–`i4`. Not carried: "App state outside history" |
| G4 | Background work stays out of the operator's Undo | DIVERGES | auto-gen commits up to five steps per card into the same 100-step history (flow 5), so a deck of about 20–25 cards can push every operator step out. Undo is not reachable from the deck (`autoGen/README.md:105-107`). Open Question D3 |
| G5 | The leave prompt is armed while the scene holds work no file holds | IMPLEMENTED | `components/useProjectFile.ts:132-136` (`saveOutcome`: only a write through the save dialog marks the project saved); the dialog is off under `navigator.webdriver` (`:17`) |
| G6 | Nothing leaves the computer | IMPLEMENTED | walk `h` and `h0`; `h0` proves the detector can see an outside request |
| G7 | Every worker is constructed in one place | IMPLEMENTED | `workers/factories.ts:12-16` |
| G8 | three.js is used only in the view layer, with one import exception | IMPLEMENTED | `threeBoundary.test.ts:14-16` |
| G9 | One renderer: the app moves to Babylon, then three.js goes | INTENDED | the decision and its port order, thumbnails included (`docs/design.md:3706-3767`); the exit criterion "until the Babylon drawing layers are complete" (`ui/renderer.ts:14`); note 4 |
| G10 | Both renderers make the same decisions, through shared renderer-free rules | DIVERGES | `components/viewport/babylon/README.md`; the Babylon tip drag draws no landing ring, which three.js does (UX register A1) |
| G11 | A support is said to exist only once a build has made it | IMPLEMENTED (2026-12-05, cia MD-07) | Add and Move are both held until a build has the id at the edit's position (`supports/heldEdits.ts`); a move says "Moving the support…" meanwhile; walk `a4s` |
| G12 | Every add gets its own answer | IMPLEMENTED (2026-12-05, cia MD-08) | a list of held edits in `App.tsx`, settled by `settleHeldEdits`; a left-out one wins the line (`heldEdits.test.ts`) |
| G13 | Every door into a card opens the screen its row would | ASSUMED | the rule is `openDoorOf` (`items/rowPurpose.ts`, tested: "the way a card opens"), applied at each door: the row (`items/ItemRow.tsx:505-513`), the enlarged view and Start (`items/ItemsPage.tsx`), `openStage` (`App.tsx:1695`). `startItem` (`:1583`) does not apply it, and `changeAngle` calls `startItem` directly (`:1776`) |
| G14 | Denture jobs set every engine slot before reading it | IMPLEMENTED | `setCaseSlots` (`denture/engine/dentureCore.ts:75-79`), the only caller of `applyTypeGraphs`; tested by `dentalTypes/typesReady.test.ts:157-169` and `:172-181` |
| G15 | Analysis-worker jobs read the engine slots at their defaults | ASSUMED | these jobs never set them (`workers/analysisWorker.ts:41-90`). It holds because aligner types carry only the locked default zone graph (`dentalTypes/typesReady.ts:70-75`), slots are per realm, and `flatBase` resets its orient graph in `finally` (`anyModel/flatBaseJob.ts:15,27-28`). Nothing tests the analysis side |
| G16 | Back and the step card's x ask before dropping the operator's rim drawing | IMPLEMENTED | Back at `App.tsx:1429`; the x at `closeStep` (cia MD-06), guarded by `commandWiring.test.ts` "leaving Rim as Step 1". Other exits: Open Question T1 |
| G17 | Every user-facing string goes through `t()` and exists in ja and zh-Hant | IMPLEMENTED | `i18n.test.ts`, `unusedKeys.test.ts`; note 5 |
| G18 | The scene is current inside an event, as the session is | DIVERGES | `sceneRef` is assigned during render (`App.tsx:198`); `send` advances `sessionRef` at once (`:267`); note 6 |
| G19 | Finished builds are released | DIVERGES | `releaseFinished` (`plate/releasedBuild.ts:77`) is built and not triggered; App's reason, "the deck does not exist yet" (`App.tsx:404-407`), no longer holds. Every read of `built` still pays the `HeldBuild` narrowing |
| G20 | Plate packing and printer profiles are part of the product | DIVERGES | retired on purpose and kept: no production caller of `plate/plateLayout.ts`, `plate/printerProfiles.ts`, `config/printers.json` (`components/usePlateArrange.ts:5-23`); their drawing code survives in both renderers (`components/viewport/types.ts:48`, `ObjectViewport.tsx:128`, `BabylonObjectViewport.tsx:426`, `components/viewport/PlateOutline.tsx`) |
| G21 | The scene table describes the app's scenes | DIVERGES | `SCENES` names the start screens `task`/`type`/`file` (`scenes/sceneMap.ts:84`); the real ids are `drop`/`items`/`file` (`App.tsx:218`). Its enable flags and fallbacks never switch a scene off |

Notes:

2. Commands that share an `edit` key merge into one step; an edit that ends where it began adds none; a command that
   changes nothing adds none.
3. The file is gzip when the browser has `CompressionStream`, plain JSON otherwise; the reader tells them apart by the
   first bytes. Its size cap is `triangleLimit × 100` bytes.
4. Both engines ship in every bundle (`App.tsx:40,193`); `?renderer=babylon` picks Babylon, read once at load
   (`ui/renderer.ts:22`). The remaining gap: the exit is judged by eye, side by side (`ui/renderer.ts:4-5`), and the walk
   checks three.js only.
5. The test is a heuristic: it reads single-quoted strings only (`i18n.test.ts:122-127`), skips any with `${` (`:136`),
   and leaves out `src/kit/` (`:90`) and an ignore list (`:93-102`). Double-quoted, template and JSX text are not checked.
6. The lag produced workarounds. A scene ref advanced inside `dispatch` would retire three of them: `exportAfter`
   (`App.tsx:1718`) and `generateAfter` (`:1733`), the `startItem` guard deleted because it "cannot fire" (`:1584-1599`),
   and auto-gen's private scene copy (`autoGen/useAutoGen.ts:174-201`). It would not retire `stageAfter` (`:1686-1692`),
   which waits for the next session stage and for orientation to finish, nor the lag in commands: `runCommand` gates on
   `ui`, which is built during render (`:1868`).

## Global Side Effects

- **Workers:** five kinds (`workers/factories.ts:12-16`): analysis (a pool of 1–3), import (per job), project, support mesh
  (two clients: preview, and export in per-job mode, `App.tsx:467-468`), and denture (serial). Each loads the wasm
  engine. ArrayBuffers are transferred. Gate and timeouts: "Concurrency and memory".
- **Browser storage:** localStorage keys `mixodental.lang`, `mixodental.theme`, `mixodental.recipes`,
  `mixodental.debugOpen`, `mixodental.printer` (dormant). sessionStorage holds the remembered Adjust state.
- **Files:** read through the file input and drag-and-drop. A project is written through `showSaveFilePicker` where the
  browser has it (not under `navigator.webdriver`), otherwise as a download; STL is always a download.
- **GPU:** one r3f or Babylon canvas, plus one shared offscreen three.js renderer for deck thumbnails.
- **Globals:** `window.mixoRefreshTokens`, `window.__mixoBootTimer`; URL switches `?renderer=babylon` and `?theme=`
  (`ui/theme.ts:25`); module variables (`rescue.ts`, the import ledger, `HEAVY_JOBS`, the buried-contact cache, the
  display-mesh WeakMap); the vendored package's registries (commands, edit modes), filled at import time, and the
  `declare module` augmentation of its types; the engine slots of each realm.
- **No network:** nothing is fetched at runtime beyond the app's own assets.

## Open Questions

### Decisions for the owner

- **D1. What each hook may touch.** Every hook receives some of `sceneRef`, `sessionRef`, `dispatch` and `send`: read and
  write access to the whole app. Decided already: the extraction measure (a module is clean when its output is narrower
  than its input, `CLAUDE.md`) and that `built`/`failedBuilds` stay in `App.tsx` (`docs/size-debt.md:123-128`). Left open
  by `docs/size-debt.md:141-143`: the shape change, one reducer per area, "a redesign, not a refactor, and its own plan".
  Does that redesign go ahead?
- **D2. A scene that event handlers can read.** `historyReducer` is pure, so `dispatch` could advance a ref at once, as
  `send` does, or the scene could move to a store read with `useSyncExternalStore`. Either retires the workarounds in
  note 6 except `stageAfter` and the command lag. Which, and is a second source of truth during a render acceptable?
- **D3. Background work in Undo (G4).** Should auto-gen's commits share the operator's 100 steps, merge to one step per
  card, or stay out of history? Tied to the deck having no Undo.
- **D4. Engine slots.** Should the engine take its graphs and case data per call instead of per-realm slots? That removes
  the two conventions in G14 and G15.
- **D5. Dormant code** (G19, G20, G21, and `rimLines.ts`, which nothing wires): wire it, or hand it to mixomesh with a
  README (the owner's rule for removed code is to hand it over, not delete it; it is recorded in the owner's notes, not in
  this repo).
- **D6. The asks.** Five separate `useState` asks (`App.tsx:305-329`, one carrying a unit) could be one tagged value with
  a payload. `App.tsx:306-313` is a stale doc comment for a removed Exit ask.

### Not traced yet

- **T1. Exits that drop a rim drawing without asking.** `mode.exit` cannot be reached in dental mode: the dental modes
  render `DentalBar` (`App.tsx:2641`), the only control that runs `mode.exit` is in `EditBar` (`EditBar.tsx:57`), and Esc
  reaches it only in edit and zones (`vendor/mixo-geocore/editing/keys.ts:83,87`). `leaveFor` clears an unseeded drawing
  without asking, on purpose (`App.tsx:2043-2045`). Not traced: whether `keepEdit` or `discardEdit` reach `leaveFor`
  with an unseeded drawing, and whether a denture's Prepare rim drawing can be lost by the x (Fable's review, a cia-ux
  CANDIDATE).
- **T2. Repeated orientation.** The same mesh and type is oriented by batch detection (`items/useBatchDetect.ts:128`),
  again at Step 1 (`components/useDentalFlow`), and again by auto-gen (`autoGen/pipeline.ts:161`), with no cache in
  `AnalysisClient`. Not traced: whether Step 1 reuses the batch answer, and whether the engine gives the same answer for
  the same input.
- **T3. The renderer exit (G9).** What does "complete" mean for the Babylon drawing layers, and should the walk run
  Babylon before three.js is deleted?

## System Verification

- Run: `npm test` (vitest; 316 files on 2026-12-05).
- Full local gate (`CLAUDE.md`): `npm run vendor:check && npm test && npm run screens && npm run build && npm run perf:check && npm run walk`, then `npm run commits:check` before a push.
