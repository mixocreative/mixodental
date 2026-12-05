# Denture engine boundary (`src/denture/engine`)

## Overview
Everything that reaches the vendored geocore for a denture. `dentureCore` is the pipeline on one thread (orient + tilt scan, lifted frame, placement, build, one-point landing check). `dentureWorker` runs it in a Web Worker and keeps live-tilt handles between calls. `dentureProtocol` types the messages. `dentureClient` is the only app-side door: one serial worker, a keyed queue, cancel by key prefix. `keyedQueue` and `liveTilt` are the two pure scheduling pieces. `dentureExport` builds every unit of a plate that holds a denture and writes STL files.

## Interface
- `DentureClient` (`dentureClient.ts:50`): `orient` (`:85`), `liveOpen` (`:91`), `liveAt` (`:97`), `liveClose` (`:103`), `place` (`:108`), `build` (`:114`), `checkLanding` (`:120`), `classifySpots` (`:126`), `detectedRim` (`:132`), `exportFiles` (`:140`), `cancel(prefix)` (`:79`), `dispose` (`:147`). Constructor takes `create: (() => WorkerLike) | null`.
- `DentureTask`, `DentureResult`, `DenturePlaceJob`, `DentureLandingJob`, `DetectedDentureRim` (`dentureProtocol.ts:32,45,28,30,23`).
- `dentureCore`: `orientAndScan` (`dentureCore.ts:82`), `scanSettingsOf` (`:91`), `liftedFrame` (`:96`), `placeDenture` (`:128`), `buildDenture` (`:149`), `checkModelLanding` (`:175`), `withUnitIds` (`:133`), `setCaseSlots` (`:75`); types `DentureJob` (`:45`), `DentureParts` (`:36`), `DentureMesh` (`:42`), `DentureRimUsed` (`:67`).
- `exportFiles(units, files, revision, onProgress?)`, `ExportUnitJob`, `ExportedFiles` (`dentureExport.ts:32,18,25`).
- `KeyedQueue.push/drop/size` (`keyedQueue.ts:13`); `liveTiltThrottle(at, onPaths, schedule?)`, `LiveTiltThrottle`, `FrameScheduler`, `animationFrames` (`liveTilt.ts:30,19,12,14`).

## Invariants
- One job at a time: `WorkerTask` is created with `concurrency: 'serial'` and `KeyedQueue.busy` allows one running entry (`dentureClient.ts:57`, `keyedQueue.ts:44-52`).
- A newer job with the same key replaces a QUEUED one, which resolves `undefined`; a running one finishes (`keyedQueue.ts:23-27` and header `:1-5`). Callers must treat `undefined` as "replaced", not "failed" (all client methods map a non-matching result to `undefined`).
- `cancel(prefix)` drops waiting jobs and aborts the running one only when its key starts with `prefix` (`dentureClient.ts:79-82`); a prefix without the `:` boundary would over-match (callers pass `orient:`, `build:<unit>:`).
- Model buffers are copied before transfer, so the scene keeps its mesh (`copyOf` `dentureClient.ts:37`; every method calls it).
- Every job sets ALL the engine's per-realm case slots (type graphs, drawn rim, flip) before running, or clears them: `setCaseSlots` is called by `orientAndScan` (`dentureCore.ts:83`), `withPolicy` (`:116`), and the worker for `live-open`, `live-at`, `detected-rim`, `classify-spots` (`dentureWorker.ts:55,64,87,95`). `typesReady.test.ts` is named as the guard (`dentureCore.ts:73`).
- The live handle is keyed by unit and freed before reopening (`dentureWorker.ts:54`); a `live-at` on a missing handle answers `{kind:'failed', reason:'closed'}` (`:65`).
- Policy handles are freed in `finally` (`dentureCore.ts:119-123`).
- Automatic tips are re-made on every build from the same pose; deletions apply by unit-local position id; the policy ids are mapped back to unit ids (`dentureCore.ts:102-112,132-142,165`).
- Progress posts: a new stage always passes, fractions in one stage are thinned to 60 ms (`dentureWorker.ts:40-46`).
- A job is dead after `DENTURE_TIMEOUT_MS` = 10 min and the worker restarts (`dentureClient.ts:22`, comment).
- Export builds only units that some planned file needs supports for, with `mode: 'export'` and the request revision; every result carries `triangles` so the gate can tell "nothing built" from "no result" (`dentureExport.ts:33-42`).
- `liveTiltThrottle`: at most one `at` in flight; the newest pending tilt is sent after it returns; an answer is delivered only if no newer tilt is pending and not disposed (`liveTilt.ts:36-49`).

## Side Effects
- Spawns and terminates a Worker (`createDentureWorker`, `src/workers/factories.ts:16`); `dispose()` -> `runner.terminate()` (`dentureClient.ts:147`).
- Worker holds module-level `live` and `liveSlots` maps (`dentureWorker.ts:23-28`) and mutates engine global slots (drawn rim, flip, type graphs).
- Wasm sessions created and freed per build (`withOneShotSite`, `dentureCore.ts:117`).
- Posts progress and transfers result buffers (`dentureWorker.ts:77-78,82`).
- Activity-list rows via `JobLabel` and `JOB_KIND` cancellability/context (`dentureClient.ts:28-39`).

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/{dental/*, supports/*, workers/*, core/*}` and `@mixo-geocore/editing/errors`; `src/dentalTypes/{typesReady,typeGraphs}`; [progress](../progress/EGM.md) (`DENTURE_STAGE`, `phaseStages`); [check](../check/EGM.md) (`ruleReasons`, `RuleReason`).
- Used by: [steps](../steps/EGM.md) hooks via `useDentureJob` ([root](../EGM.md)); `components/useSupportChecks.ts` (type `DentureClient`); `src/denture/check/dentureSpots.ts`.
- Shared state / events: worker message protocol `DentureTask/DentureResult`; `typesReady` gate (`runAfterGeometryReady(typesReady, ...)` `dentureWorker.ts:36`); engine global slots.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Client JSDoc lists keys `live:<unit>` and `landing:<unit>` | DIVERGES | doc `dentureClient.ts:46-49`; actual keys `live-open:`, `live-at:`, `live-close:`, `landing:<unit>:<tip>` at `:92,98,104,121` |
| `cancel('live-...')` could stop a live tilt | ASSUMED | no caller does; `closeLive` uses `liveClose` instead |
| A cancelled running job leaves the activity list quietly | INTENDED | comment `dentureClient.ts:72-77`; behaviour is in geocore `WorkerTask` (not read) |
| Placement and routes are not decided in `dentureCore` | IMPLEMENTED | `dentureCore.ts:31-32`; all decisions are in geocore calls |
| Engine state per realm is single-slot, so a job leaving a slot dirty would corrupt the next | ASSUMED | comment `dentureCore.ts:70-74`; guard is a test in `dentalTypes` |
| `exportFiles` model part is the denture's own mesh | IMPLEMENTED | `dentureExport.ts:30,47` |
| `export:<n>` keys never collide, so exports are never replaced | IMPLEMENTED | `dentureClient.ts:141-143` |
| `place` posts the literal `'Placing denture tips'`, not `DENTURE_STAGE.placing` ('Placing tips'); no plan reads it | DIVERGES (cosmetic) | `dentureWorker.ts:71` vs `progress/stagePlans.ts:34` |
| The worker file's header "check and the rule verdict" covers `detected-rim` and `export` | DIVERGES (header omits them) | `dentureWorker.ts:16-20` vs cases `:80,84` |
| `classifySpots` key `classify:<unit>` means a newer check replaces a queued one | IMPLEMENTED | `dentureClient.ts:127` |
| `KeyedQueue.next` rejects with `new Error('job failed')` when a rejection is falsy | IMPLEMENTED | `keyedQueue.ts:46` |

## Open Questions
- `cancel('orient:')` aborts the running job of ANY unit; fine with one active unit, wrong if units were ever scanned in parallel.
- `exportFiles` reports progress 0.8 for builds then writes files; the real STL share is not measured.
- `DENTURE_TIMEOUT_MS` is global; an export of many units shares the 10-minute limit.
- `dentureWorker` imports `../../workers/engineSource` for side effects first; order dependence is undocumented here.

## Verification
- Run: `npx vitest run src/denture/engine`
