# mixoDental Blueprint (`src/`)

Reverse-engineered on 2026-12-05 by `egm-bootstrap` from the code at `9bbd40c8` plus that day's audit fixes (`a0033235`,
`3b96315f`). It describes what the code **does**, and keeps that apart from what the docs and comments **intend** and what
the design **assumes**. Every claim in the tables carries a status: IMPLEMENTED (seen in code), INTENDED (stated in docs or
comments, not seen enforced), ASSUMED (nobody checks it), DIVERGES (intent and code disagree). Nothing here endorses a decision
because it exists. The 42 child contracts (`*/EGM.md`) carry the per-folder detail. The human `README.md` files are the
authors' own notes and are not changed.

Revised the same day after a Goldfish review (`docs/egm/consolidated_review_report.md`, resolutions in
`docs/egm/goldfish_review_report.md`). Line numbers are evidence for the sentence they follow, not the description itself:
they go stale first, the responsibility stated before them does not.

## System Overview

**What it is.** A browser-only tool (React 18; three.js today, moving to Babylon.js, see the renderer row below) that takes
dental scans (aligner, retainer, denture, or any other model), orients each for resin printing, decides where supports may
grow, generates and edits the supports, and writes printable STL. A whole case can be saved as one `.mixodental` file. There
is **no server and no autosave**: the scene the user works on lives in one reducer in memory (`App.tsx:196`). Some of what the
user said lives beside it, outside history and the file (see "App state outside history").

**What the vendored engine package holds — more than geometry.** `vendor/mixo-geocore` is vendored as built, imported as
`@mixo-geocore/...`, and its hash is checked by `npm run vendor:check`. It ships two things:

1. the Rust/wasm **geometry**: STL parsing, welding, orientation, support placement and building, checks, picking;
2. about 38 TypeScript modules of **host plumbing and the UI state machine**: the session reducer (`initialSession`,
   `reduceSession`, `startsEditing`), the command registry (`resolve`, `keyAction`, the panel locks, `sessionStatus`, the undo
   toast), the edit-mode registry (`registerEditMode`), and the worker host (`WorkerTask`, `serveTask`, `SupportMeshClient`,
   `TriangleGate`) (`App.tsx:112-151`).

This repo **extends** that state machine rather than owning it: TypeScript `declare module` augmentation of the vendored
types, plus registration into the package's module-level registries when `src/dental/editingMode.ts` is imported
(`editingMode.ts:13,39`). The registration must run before the first session is made, which `main.tsx:3` and the vitest
`setupFiles` (`vite.config.ts:41`) arrange by import order. Consequence: a new command, a new `ui` field or a new mode means an
engine-repo change and a new vendor hash. The edit-mode registry has exactly one registered mode (dental). What this repo owns
is the scene and its reducer, the screens, the worker clients, and the decisions about *which* engine call to make *when*.

**The shape of the app, as five folder groups.** This is a grouping, **not a dependency rule**: "Flows" holds React state
hooks (`useAutoGen`, `useBatchDetect`, `useSupportEdits`), "View" holds flow hooks (`useDentalFlow`, `useSupportBuilds`), and
the Shell's `i18n.ts` imports Flows (`i18n.ts:9`). The only boundary a test enforces is three.js (`threeBoundary.test.ts`).

| Group | Folders | Its job |
|---|---|---|
| Shell | `App.tsx`, `main.tsx`, `rescue.ts`, `i18n.ts` | boot, one scene history, one session, the command switch, every feature hook, and a large body of flow state (see below) |
| State | [`state`](./state/EGM.md), [`core`](./core/EGM.md), [`plate`](./plate/EGM.md), [`recipes`](./recipes/EGM.md), [`config`](./config/EGM.md) | the serialisable scene and its reducer, the project file, conventions, build views, saved setting sets |
| Flows (rules and their hooks) | [`dental`](./dental/EGM.md), [`denture`](./denture/EGM.md), [`supports`](./supports/EGM.md), [`autoGen`](./autoGen/EGM.md), [`anyModel`](./anyModel/EGM.md), [`dentalTypes`](./dentalTypes/EGM.md), [`items`](./items/EGM.md), [`deck`](./deck/EGM.md), [`scenes`](./scenes/EGM.md), [`bench`](./bench/EGM.md) | what each step, card and edit means, and what it dispatches |
| View | [`components`](./components/EGM.md) (with [`viewport`](./components/viewport/EGM.md), [`viewport/babylon`](./components/viewport/babylon/EGM.md)), [`ui`](./ui/EGM.md), [`progress`](./progress/EGM.md), [`locales`](./locales/EGM.md) | panels, docks, the two 3D renderers, icons, theme, progress, translations |
| Off-thread | [`workers`](./workers/EGM.md), [`denture/engine`](./denture/engine/EGM.md) | five worker kinds around the engine: analysis (a pool), import, project, support mesh (preview and export), denture |

Dev-only and test-only: [`kit`](./kit/EGM.md) (designer catalogue, `kit.html`), [`goldens`](./goldens/EGM.md) (pipeline snapshots).

## Local Interface & Invariants

The files directly in `src/`:

- **`App.tsx` (2,685 lines)**, `export default function App()` (`App.tsx:195`):
  - **Scene — the user's work, undoable.** `useReducer(historyReducer, emptyScene, createSceneHistory)` (`:196`),
    `scene = history.present`. `sceneRef.current` is assigned **during render** (`:198`), so inside an event handler it is
    one render behind any `dispatch` made in the same tick. `dispatch(command, edit?)` (`:201`) queues one history action.
  - **Session — the screen, not undoable.** Mode, tool, selection, dental stage, in `useState(initialSession)`, advanced by
    `send(event)` through `reduceSession` and the registered mode reducers. Unlike the scene, `send` writes
    `sessionRef.current = next` **before** `setSession` (`:267`), so a session read in the same tick is current. Kept out of
    history on purpose: Undo changes work, not the screen.
  - **Undo floor.** Undo stops at `undoFloor`: the scene when a mode was entered (`:262`), or — for each dental step — the
    scene once that step's opening commands have rendered (`stepFloorDue`, `:250-251`, `:278-283`). The floor is ignored while
    the mode is `off` (`:284`).
  - **Commands.** `runCommand(id)` (`:1302`) is the one switch that executes every registry command (about 65 cases). Keys,
    buttons and the keydown handler (`:2137-2162`) all reach it. `ui: UiState` (`:1868`, about 50 fields) feeds
    `resolve(id, ui)`, which gives each command its enabled state, label and reason.
  - **Features.** Composes about 20 hooks: import, export, project file, support builds and checks, regenerate, dental flow
    and preview, area painting, rim drawing, support edits, batch detect, thumbnails, auto-gen, recipes, lay flat, auto check,
    free transform, plate arrange, and the denture job. Each receives `sceneRef`, `sessionRef`, `dispatch` and/or `send`: read
    and write access to the whole app, not a slice.
  - **Screens.** `startScreen: 'drop' | 'items' | 'file' | null` (`:218`). The deck renders at `:2315`, the viewport at
    `:2558`; the deck, viewport, jobs and settings panels each sit in a `PanelBoundary` (`components/PanelBoundary.tsx:29`;
    `App.tsx:2315,2558,2624,2647`), so one panel's crash does not take the app.
- **`main.tsx`**: imports `./dental/editingMode` and `./workers/engineSource` for their side effects first (`:3-4`), clears
  the boot timer `window.__mixoBootTimer` (`:33`), then `startTheme()`, `hasWebGL2()`, `typesReady()`, and renders
  `<StrictMode><AppBoundary><App/></AppBoundary></StrictMode>` (`:82`). Otherwise it shows a stopped screen:
  `'no-webgl2' | 'engine'`.
- **`AppBoundary.tsx`**: the whole-app error boundary. On a crash it offers Save when `rescue.ts` holds a saver.
- **`rescue.ts`**: a module slot, `publishSceneSave` / `sceneSave` (`:22`, `:27`). App publishes `saveProject` while the scene
  has units (`App.tsx:1000`).
- **`i18n.ts`**: `t`, `plural`, `Message`, `setLanguage`, `detectLanguage` (localStorage `mixodental.lang`). The English text is
  the key, and the retainer lines are derived from the aligner lines by regex (`withRetainerLines`, `:95`).
- `productNaming.ts`, `glossary.ts`, `termsText.ts`: product words, the glossary checked by test, and the terms page text.

### App state outside history

What App holds beside the scene history, and whether Undo or the project file carries it. A re-implementer must know that
these survive or vanish independently of the work.

| State | Kind | Undo | Project file |
|---|---|---|---|
| `built`, `failedBuilds` (support builds per unit) | `useState` maps | no — rebuilt from the scene | no — rebuilt on open |
| `unitPurposes` (the type the operator named this sitting) | `useState` map (`:235`) | no | no. A unit's own typed work wins over it (`items/rowPurpose.ts:23-29`), so only a unit with no typed work yet loses its type on save or keeps a stale one after Undo |
| `undoFloor`, `stepFloorDue`, detour snapshots | refs | — (they bound Undo) | no |
| `added` (the held add ring and its outcome) | single `useState` slot (`:338`) | no | no |
| `refusedFiles`, batch-detection and auto-gen card maps | `useState` | no | no |
| five ask flags: `backAsk`, `discardAsk`, `rimBackAsk`, `angleAsk`, `removeAsk` | separate `useState` booleans (`:305-329`) | no | no |
| `stageAfter`, `exportAfter`, `generateAfter` (act after the next render) | `useState` (`:1692`, `:1718`, `:1733`) | no | no |

## Subdirectories & System Boundaries

- [anyModel](./anyModel/EGM.md): lays an Any model on its largest flat face through the engine's flat-base graph, with a hover
  preview. The turn and its marker are one Undo.
- [autoGen](./autoGen/EGM.md): unattended Steps 1–3 for a deck card. A five-call pipeline that runs one card at a time on its
  own copy of the scene, asking `live()` after every await.
- [bench](./bench/EGM.md): names the app at rest (mode `off`) and pins its three properties. `BENCH_REGIONS.place` is read by
  no code.
- [components](./components/EGM.md): the view layer and the `use*` hooks lifted out of App. Each hook owns one job: import,
  export, project file, builds, checks, regenerate, fix spot, dental Steps 1–2.
  - [viewport](./components/viewport/EGM.md): both renderers, the `ViewportPort` seam, and the renderer-free click, drag and
    brush rules.
  - [viewport/babylon](./components/viewport/babylon/EGM.md): Babylon adapters only. Their sole importer is
    `BabylonObjectViewport.tsx`.
- [config](./config/EGM.md): `printers.json`, dormant.
- [core](./core/EGM.md): conventions, the left-handed mirror, and the plate triangle ledger.
  - [core/import](./core/import/EGM.md): header classification and triangle estimates before parsing.
  - [core/surfacePath](./core/surfacePath/EGM.md): paths of anchors on a surface (the rim's geometry).
- [deck](./deck/EGM.md): the job tally and the one sentence under the cards.
- [dental](./dental/EGM.md): the aligner/retainer flow as a registered edit mode: session types, reducer, predicates, and the
  button registry.
  - Children: [area](./dental/area/EGM.md), [rim](./dental/rim/EGM.md), [supports](./dental/supports/EGM.md),
    [editing](./dental/editing/EGM.md) (test fixtures).
- [dentalTypes](./dentalTypes/EGM.md): discovers, validates and registers the saved type files per engine realm. It also owns
  type rules, graphs and app defaults.
- [denture](./denture/EGM.md): the denture workflow, with its own worker, steps, check, parts, progress, settings and state.
  - Children: [check](./denture/check/EGM.md), [engine](./denture/engine/EGM.md), [parts](./denture/parts/EGM.md),
    [progress](./denture/progress/EGM.md), [settings](./denture/settings/EGM.md), [state](./denture/state/EGM.md),
    [steps](./denture/steps/EGM.md) ([orient](./denture/steps/orient/EGM.md), [start](./denture/steps/start/EGM.md),
    [supports](./denture/steps/supports/EGM.md)).
- [goldens](./goldens/EGM.md): snapshot tests of the whole support pipeline. Production code never imports it.
- [items](./items/EGM.md): the deck (one card per model and per refused file), batch orientation, thumbnails, and stage doors.
- [kit](./kit/EGM.md): the dev-only designer catalogue.
- [locales](./locales/EGM.md): ja and zh-Hant dictionaries keyed by the English text.
- [plate](./plate/EGM.md): build views (live), plus dormant plate packing and printer profiles.
- [progress](./progress/EGM.md): the three kinds of waiting and the one `Progress` component.
- [recipes](./recipes/EGM.md): named support-setting sets in localStorage.
- [scenes](./scenes/EGM.md): the scene table (start, object, bench). Only `flowEndsAtExport` is read at runtime; nothing ever
  switches a scene off, and the table is stale (see the dormant row).
- [state](./state/EGM.md): `PrintScene` / `PrintUnit`, `reduceScene`, `sceneNormalize`, history (100 steps), and the project
  codec (`projectEncoding.ts`) and file (`projectFile.ts`, version 2, gzip where `CompressionStream` exists).
- [supports](./supports/EGM.md): renderer-free meaning of support edits: tip move, selection to commands, `useSupportEdits`,
  add outcome.
  - [supports/unresolved](./supports/unresolved/EGM.md): tooltip text for unresolved points.
- [ui](./ui/EGM.md): Icon / Art, theme, token colours, renderer switch, small shared controls.
  - [ui/parts](./ui/parts/EGM.md): the print-angle dial.
- [workers](./workers/EGM.md): analysis, import and project worker clients and protocols. Every worker is built in
  `factories.ts`.

## Cross-Module Interactions (the system's data flows)

The work moves through these paths. A defect in this app has usually lived in one of them, not inside a function.

1. **Import:** a dropped file is classified and estimated (`core/import`), then held against the plate quota (`core/plateLedger`,
   one module-level ledger in `components/useImportFiles.ts`). STL is parsed and welded in the import worker; glTF is parsed on
   the main thread with three's `GLTFLoader` (`useImportFiles.ts:192-194`) and only welded in the worker (`:198`). The units
   are placed (`state/import`, `placeImportedUnits`) and dispatched into the scene.
2. **Deck to screen:** each card is oriented in the background (`items/useBatchDetect`, one job at a time on the analysis
   worker). Its stage marks (`items/stageMarks`) and its door (`items/stageDoor`) decide which screen a press opens. App's
   `startItem`, `openStage` or `onAnyOpen` then sets the session. The rule "an Any model card opens the plain editor" lives at
   **each door**, not in `startItem` (see the doors row).
3. **Aligner flow:** the dental session (`dental/dentalReducer`) moves Rim (`dental/rim`, Step 1 when no rim is found) → Print
   angle → Area (`dental/area`) → Supports (`dental/supports`). Each step writes scene commands (`rim/set`, `dental/set`,
   `dental/stamps/add`, `transform/set`). Supports are built off-thread (`components/useSupportBuilds`, the support-mesh
   worker), and the result is kept in App's `built` and `failedBuilds` maps. A build counts as current only while it belongs
   to the **same unit object** (`===`, `plate/buildViews.ts:36,90`): this rests on the reducer returning untouched units
   unchanged, and any pass that rebuilds units (normalising, opening a project) makes every build stale.
4. **Edits:** the viewports turn pointer input into meaning through shared rules (`supports/tipMove`, `components/viewport/
   clickOwner`, `dragSession`). `supports/useSupportEdits` dispatches the commands. The next build answers each add
   (`supports/addOutcome`, reading the build's `leftOut`).
5. **Auto-gen:** `autoGen/useAutoGen` drives the same stage functions as the editor (`dental/stages.ts`) on a private scene
   copy — kept because `sceneRef` lags a dispatch (`useAutoGen.ts:174-190`) — and commits each stage as one `batch` dispatch,
   so **each commit is one step of the operator's Undo history**: up to five per card (`autoGen/pipeline.ts:168,186,241,254,
   277`). A run is cancelled by three explicit calls only — the card's type changes (`App.tsx:567`, `:621`) or the card is
   opened (`:1641`) — and stops itself when `live()` finds its run superseded or its unit gone. Other edits to the card do not
   cancel it.
6. **Denture:** its own job host (`denture/useDentureJob`) and serial worker (`denture/engine`), which sets every engine case
   slot on every job. It is coupled to the rest more than "separate" suggests: denture builds go into App's shared `built` map
   through `useSupportBuilds` (`components/useSupportBuilds.ts:41-42,107`), about 25 files outside `denture/` import from it,
   and the rim step calls the engine on the main thread (`denture/steps/orient/useDentureRim.ts:87`).
7. **Leaving the browser:** STL export (`components/useExport`, one file at a time, always a download link —
   `useExport.ts:139` — and refusing supports planted before a turn) and the project file (`components/useProjectFile` ↔
   `state/projectEncoding` ↔ `state/projectFile`). `beforeunload` warns while the scene holds work no file holds, and
   `rescue.ts` offers a save on a crash.
8. **Engine realms:** the main thread and every worker load the engine and register the type files (`dentalTypes`,
   `typesReady`). Some engine state is a module-level slot per realm (zone and orient graphs, denture case slots). The two
   worker kinds that read them follow two different conventions — see the slots rows.

## Concurrency and memory

The app is bounded by browser memory, so how many engine jobs run at once is a system concern. It is controlled in several
places, none of which owns the whole:

| Mechanism | Where | Covers |
|---|---|---|
| `HEAVY_JOBS`, one app-wide `TriangleGate(refusalLimit(RUNTIME))` | `App.tsx:182-183` | the preview build, the export build and six analysis job kinds (`App.tsx:467-469`, `workers/analysisClient.ts:190`) |
| the plate triangle ledger | `components/useImportFiles.ts:39` (`core/plateLedger.ts`) | imports, until the scene shows the units |
| analysis worker pool, 1–3 workers (`floor(cores / 2)`) | `workers/analysisClient.ts:40-42` | placement and checks |
| batch orientation queue, one card at a time | `items/useBatchDetect.ts:26-33` | deck orientation, on top of the analysis pool |
| auto-gen queue, one card at a time | `autoGen/useAutoGen.ts` | unattended Steps 1–3 |
| denture worker, serial | `denture/engine/dentureClient.ts:57` | denture jobs |

**Outside `HEAVY_JOBS`:** denture jobs, import, project read/write, and the main-thread rim call. **Timeouts:** analysis
10 min (`analysisClient.ts:37`), batch orientation 2 min (`useBatchDetect.ts:21`), import 5 min (`importClient.ts:9`),
denture 10 min (`dentureClient.ts:22`). **Peak:** up to three analysis workers, the preview and export mesh workers, import,
project, denture and the main thread — about eight engine instances at once. No measurement of that peak is recorded.

## Global Invariants

| Claim | Status | Evidence |
|---|---|---|
| The App reducer is the only store of the user's **scene**: no server, no autosave | IMPLEMENTED | `App.tsx:196`; `rescue.ts` header ("no server, no autosave"). Not the only store of what the user **said**: see "App state outside history" |
| Undo: one step per scene command, except that commands sharing an `edit` key coalesce into one step, an edit that ends where it began leaves none, and a command that changes nothing adds none; history keeps 100 steps; the session is outside history | IMPLEMENTED | `state/history.ts:18,44-55`; actions `command`, `cancelEdit`, `undo`, `redo`, `replace`, `restore` (`:102-111`); floors in `App.tsx:250-251,263,278-284` |
| Background work and the operator share one Undo history | IMPLEMENTED, unexamined | auto-gen commits up to five steps per card into the 100-step history (flow 5), so a deck of about 20–25 cards can push every operator step out. Undo is not reachable from the deck (`autoGen/README.md:105-106`) |
| A saved project reopens to the same work | IMPLEMENTED for the scene | `state/projectEncoding.ts`, `state/projectFile.ts:18` (`PROJECT_VERSION = 2`), gzip by magic bytes when `CompressionStream` exists (`:63-71`), size cap `triangleLimit × 100`; walk `i1`–`i4`. Not carried: `unitPurposes` and the rest of "App state outside history" |
| The leave prompt is armed while the plate holds work no file holds | IMPLEMENTED | `components/useProjectFile.ts:132-136` (`saveOutcome`: only a write through the save dialog marks the project saved). The save dialog is off under `navigator.webdriver` (`:17`) |
| Nothing leaves the computer | IMPLEMENTED | walk `h` and `h0` (the detector is proven able to see an outside request) |
| Every worker is constructed in one place | IMPLEMENTED | `workers/factories.ts:12-16` (five factories) |
| three.js is used only in the view layer (plus one import exception) | IMPLEMENTED | `threeBoundary.test.ts:14-16` |
| One renderer: the app moves from three.js to Babylon, then three.js goes | INTENDED, no exit criterion | `ui/renderer.ts:1-4` (owner's decision, 2026-11-16). Both engines ship in every bundle (`App.tsx:40,193`). Babylon is chosen by `?renderer=babylon`, read once at load (`ui/renderer.ts:22`). The walk drives three.js only, so Babylon parity is not gated. Deck thumbnails are always three.js (`components/viewport/deckRig.ts:3`), so the migration cannot finish as planned |
| Both renderers make the same decisions, through shared renderer-free rules | INTENDED, partly DIVERGES | `components/viewport/babylon/README.md`; the Babylon tip drag draws no landing ring, which three.js does (UX register A1) |
| A support is said to exist only once a build has made it | DIVERGES | Add waits (`supports/addOutcome.ts`); a tip move says "Support moved." at once (`supports/useSupportEdits.ts:168`, cia MD-07) |
| Every door into an item opens the screen its card would | ASSUMED — held at each door, not in one place | `startItem` (`App.tsx:1583`) has no Any model branch and `changeAngle` calls it directly (`:1776`). The rule holds because every door routes Any model cards first: the card (`items/ItemRow.tsx:511-513`), the enlarged view and Start (`items/ItemsPage.tsx:411,494`), `openStage` (`App.tsx:1695`). Guard for the enlarged view: `ItemsPage.test.tsx` "the enlarged card" (cia MD-05) |
| Back and the step card's x ask before dropping the operator's drawing | IMPLEMENTED since 2026-12-05 | Back at `App.tsx:1429`; the Rim x at `closeStep` (cia MD-06), guard `commandWiring.test.ts` "leaving Rim as Step 1". Not shown for every exit: see Open Question 5 |
| Denture jobs set the engine's graph and case slots before reading them | IMPLEMENTED, test-guarded | `setCaseSlots` (`denture/engine/dentureCore.ts:75-79`) calls `applyTypeGraphs` (its only caller, `:76`); `dentalTypes/typesReady.test.ts:157-169` (a typeless job does not inherit graphs) and `:172-181` (the worker never sets a slot alone) |
| Analysis-worker jobs read the graph slots at their defaults | ASSUMED | these jobs never set the slots (`workers/analysisWorker.ts:41-90`). It holds because aligner types can only carry the locked default zone graph (`dentalTypes/typesReady.ts:70-75`), slots are per worker instance, and `flatBase` resets its orient graph in `finally` (`anyModel/flatBaseJob.ts:15,27-28`). Nothing tests the analysis side |
| `sceneRef.current` is current inside an event, as `sessionRef.current` is | DIVERGES | intent: one current scene. Code: `sceneRef` is assigned on render (`App.tsx:198`) while `send` advances `sessionRef` synchronously (`:267`). The lag is a root cause, not a trap to remember: it produced three after-render state machines (`stageAfter`, `exportAfter`, `generateAfter`, `:1692-1746`), a hand-built post-dispatch unit in `changeAngle` (`:1773-1776`), a deleted `startItem` guard that "cannot fire" (`:1584-1599`), and auto-gen's private scene copy (`autoGen/useAutoGen.ts:174-201`). See Open Question 2 |
| Every user-facing string goes through `t()` and exists in ja and zh-Hant | IMPLEMENTED (heuristic) | `i18n.test.ts` collects single-quoted strings only (`:122-127`), skips any with `${` (`:136`), excludes `src/kit/` (`:90`) and an ignore list (`:93-102`); double-quoted, template and JSX text are not checked. `unusedKeys.test.ts` |
| Memory: finished builds are released | DIVERGES, premise stale | `releaseFinished` (`plate/releasedBuild.ts:77`) is built and not triggered. App's reason is "the deck does not exist yet" (`App.tsx:404-407`); the deck and its thumbnails now exist. Meanwhile every read of `built` pays the `HeldBuild` narrowing |
| Plate packing and printer profiles are part of the product | Retired on purpose, kept | `plate/plateLayout.ts`, `plate/printerProfiles.ts`, `config/printers.json` have no production caller since the build plate was retired (`components/usePlateArrange.ts:5-23`). Their drawing code survives in both renderers (`components/viewport/types.ts:48` `plate?`, `ObjectViewport.tsx:128`, `BabylonObjectViewport.tsx:426`, `components/viewport/PlateOutline.tsx`); no caller passes `plate=` |
| The scene table describes the app's scenes | DIVERGES (stale) | `SCENES` names the start screen ids `task`/`type`/`file` (`scenes/sceneMap.ts:84`); the real ids are `drop`/`items`/`file` (`App.tsx:218`). Its enable flags and fallbacks are never used to switch a scene off |

## Global Side Effects

- **Workers:** five kinds (`workers/factories.ts:12-16`): analysis (a pool of 1–3), import (per job), project, support mesh
  (two clients on it: preview, and export in `per-job` mode, `App.tsx:467-468`), and denture (serial). Each loads the wasm
  engine. ArrayBuffers are transferred. Timeouts and the job gate: "Concurrency and memory".
- **Browser storage:** localStorage keys `mixodental.lang`, `mixodental.theme`, `mixodental.recipes`, `mixodental.debugOpen`, and
  `mixodental.printer` (dormant). sessionStorage holds the remembered Adjust state.
- **Files:** read through the file input and drag-and-drop. A project is written through `showSaveFilePicker` where the browser
  has it (and not under `navigator.webdriver`), otherwise through a download; STL is always a download.
- **GPU:** one r3f or Babylon canvas, plus one shared offscreen WebGL renderer (three.js) for deck thumbnails.
- **Globals:** `window.mixoRefreshTokens`, `window.__mixoBootTimer`; URL switches `?renderer=babylon` and `?theme=`
  (`ui/theme.ts:25`); module slots (`rescue.ts`, the plate ledger, `HEAVY_JOBS`, buried-contact cache, display-mesh WeakMap);
  the vendored package's module-level registries (commands, edit modes) filled at import time, and the `declare module`
  augmentation of its types; and the engine's per-realm slots.
- **No network:** nothing is fetched at runtime beyond the app's own assets.

## Open Questions (for the review)

1. **Access breadth, not line count.** `App.tsx` holds about 65 command cases, 20 hooks, a 50-field `ui` literal and the state
   listed in "App state outside history". Every hook receives `sceneRef`, `sessionRef`, `dispatch` and `send` — read and
   write access to the whole app — which is why every extraction measures as a hub in `docs/size-debt.md`. Is the target to
   narrow what each hook may touch (one reducer per area, as size-debt names), and does that change the hub measure? The
   size-debt ruling is recorded as decided, so this is the owner's question.
2. **A scene that event handlers can read.** `historyReducer` is pure, so `dispatch` could advance a ref synchronously the
   way `send` already does for the session, or the scene could move to a store read with `useSyncExternalStore`. Either would
   retire the workarounds in the `sceneRef` row. Which, and is the cost (a second source of truth during a render) acceptable?
3. **Background work in the operator's Undo.** Should auto-gen's commits enter the same 100-step history as the operator's
   edits, coalesce to one step per card, or stay out of it?
4. **The engine boundary.** Should the session and command layer (now in the vendored package and extended by augmentation)
   live in this repo, and should the engine's per-realm slots be passed per call instead of set? The second removes the two
   slot conventions.
5. **Exits that may skip the drawing question.** `mode.exit` is visible whenever the mode is not `off`
   (`vendor/mixo-geocore/editing/commands.ts:261-265`) and sends `exit` with no question (`App.tsx:1456`). Esc reaches it only
   in edit and zones modes (`keys.ts:83,87`). Can any control reach it at the Rim step? Not traced; a cia-ux lens D cell.
6. **The renderer exit.** What finishes the Babylon migration — parity in the walk, a deck rig without three.js — and by when?
7. **Dormant code** (plate packing, printer profiles and their drawing code, `releaseFinished`, `rimLines.ts` unwired, the
   stale scene table): wire it, hand it to mixomesh with a README (the owner's rule for removed code), or retire it here?
8. **Repeated orientation.** The same mesh and type is oriented by batch detection (`items/useBatchDetect.ts:128`), again at
   Step 1 (`components/useDentalFlow`) and again by auto-gen (`autoGen/pipeline.ts:161`), with no cache in `AnalysisClient`.
   Not traced whether Step 1 reuses the batch answer, nor confirmed that the engine is deterministic for one input.
9. **The add-outcome slot is single** (`App.tsx:338`). Should outcomes be per add (cia MD-08)?
10. **Five ask flags** (`App.tsx:305-329`) can be on at once in principle. Should they be one tagged value?

## System Verification

- Run: `npm test` (vitest; 316 files on 2026-12-05).
- Full local gate (`CLAUDE.md`): `npm run vendor:check && npm test && npm run screens && npm run build && npm run perf:check && npm run walk`, then `npm run commits:check` before a push.
