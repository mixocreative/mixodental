# Stage 5: Initial Zoom Out (`src/EGM.md`, full file)

Reviewer: `egm-zoom-out` against `zoom-out-standard.md`. These are the raw findings, still to be verified against the
source (see `consolidated_review_report.md`).

**Verdict:** The system does its core job. The blueprint gets the most important boundary wrong. It treats several
symptoms of one state-ownership problem as normal. It describes about four pieces of speculative or dormant machinery as
neutral facts. It has enough context to review the data flows. It does not have enough to review the mode and session
logic, how concurrent work is managed, or what falls outside Undo and the project file.

| # | Sev | Target lines | Finding | Source evidence (as reported) |
|---|---|---|---|---|
| Z1 | 🔴 | 16–19, 40–44, 77–78 | The repo/engine boundary is drawn in the wrong place. The UI state machine (session reducer, command registry, keys, panel locks, status lines, toasts) comes from `@mixo-geocore/editing/*` and sits behind a declaration-merging mode registry that has one user. | `App.tsx:112-151`; `vendor/mixo-geocore/editing/modes.ts:8-22,95`; `dental/editingMode.ts:39`; `README.md:214` and the `App.tsx:214` comment name a `src/editing/` that does not exist |
| Z2 | 🔴 | 14, 38–42, 136–137, 148, 168–170 | State is owned in four places: the history reducer, the session `useState`, refs updated during render, and about a dozen `useState` maps. The "ref is one render behind" trap is recorded as a fact when it is the symptom. Each hook works around it in its own way. The real decision (one store that can be read synchronously) is not named. | `App.tsx:196-199,238,254-277,1585-1599,1773-1776`; `core/plateLedger.ts:24` |
| Z3 | 🔴 | 11, 28, 68–71, 143 | The doc calls the two renderers "default + opt-in". The code calls it a migration (`renderer.ts:2`). Both are imported statically. The deck thumbnails are always drawn with three.js. There is no exit criterion. | `App.tsx:40,193`; `ui/renderer.ts:2,14`; `viewport/deckRig.ts:3`; `package.json:58-65` |
| Z4 | 🟡 | 14, 136, 138 | `unitPurposes` (the file's type) is App `useState`: it is outside Undo and is not in the project file. The Any-model marker, by contrast, is in the scene. This contradicts "the reducer is the only store of the user's work". | `App.tsx:235,591,598-602,626-633`; `state/projectEncoding.ts` |
| Z5 | 🟡 | 72, 92, 151, 157–158, 173–174 | Dormant plate and printer code is kept for a hypothetical consumer. Its drawing code survives in both renderers. | `usePlateArrange.ts:8-23`; `viewport/types.ts:48`; `ObjectViewport.tsx:128`; `BabylonObjectViewport.tsx:426` |
| Z6 | 🟡 | 150, 173 | The stated precondition for `releaseFinished` ("the deck does not exist yet") no longer holds. Every read of `built` still pays the `HeldBuild` narrowing cost. | `App.tsx:380-420,406,394,436-439` |
| Z7 | 🟡 | 27, 65, 95 | `scenes`/`bench` are specifications written as code. `SCENES` is stale (`start:'run'`, and the screen ids do not match). Nothing is ever switched off. `BENCH_REGIONS.place` is unread. | `scenes/sceneMap.ts:33-39,84,124-127`; `StartScreen.tsx:17`; `bench/benchScene.ts:56` |
| Z8 | 🟡 | 112–116, 122–123 | The same orientation is computed again on each door: batch detection, then opening at Step 1, then autoGen. There is no cache. | `items/useBatchDetect.ts:128`; `useDentalFlow.ts:174`; `autoGen/pipeline.ts:161`; `workers/analysisClient.ts` |
| Z9 | 🟡 | 109–112, 124–125, 147, 155–156, 171 | Concurrency and memory control are spread over six mechanisms: `HEAVY_JOBS`, `PlateLedger`, the batch queue, the autoGen queue, the denture keyed queue, and the timeouts. None of them is described as a whole. | `App.tsx:183`; `useImportFiles.ts:39`; `useBatchDetect.ts:21,26-33`; `analysisClient.ts:65`; `dentalTypes/typeGraphs.ts:69-74` |
| Z10 | 🟡 | 21–31, 142 | The five-layer table is a grouping of folders, not a dependency rule. "Flows" holds React hooks. `i18n.ts` (Shell) imports from Flows. | `i18n.ts:9` |
| Z11 | 🟢 | 33–57, 105–130 | Missing context: the modes and stages as a state machine, a list of the state that sits outside history, what the project file saves, and the model for cancelling and failing jobs. There are five separate ask flags. | `App.tsx:305-329` |
| Z12 | 🟢 | 37–53 | The shell section is written as line numbers rather than responsibilities, and it goes stale first. | — |

Reviewer's own gaps: it read only the head of `design.md` and only 4 of the 42 child contracts. Z4 (`purposesOf`) and
Z8 (whether the engine is deterministic) were marked as likely but not proven.
