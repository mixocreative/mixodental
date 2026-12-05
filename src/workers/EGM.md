# Off-main-thread jobs (`src/workers`)

## Overview
The app's own worker layer: for each job a client (main thread), a protocol (the message types) and a worker body. Jobs: analysis
(placement, dental detection, support check, flat-base, drop-collapsed), import (STL stream / glTF weld), project (open a
`.mixodental`), plus the mesh worker (support build/export) whose client, protocol and body live in the VENDORED engine package and are
only wrapped here. The generic machinery (`WorkerTask`, `serveTask`, `jobActivity`, `geometryClient`, `meshClient`, `meshWorker`, TriangleGate)
is NOT in this folder: it is `vendor/mixo-geocore/host/workers/*`. Legacy human notes: `./README.md` (not modified; its worker-plumbing claims
are mostly accurate, its "32 files" and some `core/README.md` paths are stale).

## Interface
- Protocols (types only): `analysisProtocol.ts` `AnalysisTask` (11 `kind`s: `place`, `dental-place`, `dental-orient`, `dental-region`, `dental-retune-place`, `dental-tilt-scan`, `dental-confirm-tilt`, `dental-risk`, `flat-base`, `drop-collapsed`, `check`) -> `AnalysisResult` (`:16-48`); `importProtocol.ts` `ImportTask` (`stl` | `weld`), `PreparedMesh {display?, pickIndex?}` (`:6-18`); `projectProtocol.ts` `ProjectTask {file, triangleLimit}`, `ProjectResult {scene}`.
- Clients: `analysisClient.ts` `AnalysisClient` (`:56`) with `place`, `dentalPlace`, `dentalOrient`, `dentalRegion`, `retunePlaceDental`, `dentalTiltScan`, `dentalConfirmTilt`, `dentalRisks`, `flatBase`, `dropCollapsed`, `check`, `cancel(key)`, `busy()`, `dispose()`; `analysisPoolSize(cores)` (`:40`, 1..3). `importClient.ts` `ImportClient.readStl/weld` (`:17`). `projectClient.ts` `ProjectClient.open(file, triangleLimit)` (`:11`).
- Worker bodies (side-effect modules, each calls `serveTask` once): `analysisWorker.ts`, `importWorker.ts`, `projectWorker.ts`, `meshWorker.entry.ts` (wraps the engine's `setMeshWorkerReady`).
- Plumbing: `factories.ts` `createImportWorker|createProjectWorker|createAnalysisWorker|createMeshWorker|createDentureWorker` (`:12-16`; null without `Worker`); `engineSource.ts` (`configureGeometry(glue, wasmUrl)`, `:8`); `jobErrors.ts` `codedJobError`, `rebuiltJobError`; `analysisJobVocabulary.ts` `DETECT_CONTEXT`, `jobVocabulary`, `detectFailureText`; `prepareImport.ts` `weldRawWithWasm`, `centerImportedWithWasm`, `decimateWithWasm`, `prepare`, `diagnoseImported`, `buffers`; `stlSession.ts` `openStlSession`, `pushStl`, `finishStl`, `parseStlBytes`, `stlWasmError`, `nonFiniteError`; `pickIndexes.ts` `setPickIndex`/`pickIndexFor`/`buildPickIndexData`.

## Invariants
- A worker is only constructed in `factories.ts` (Vite needs the literal `new Worker(new URL(...))` at the call site). Clients get the factory injected; `null` means no Worker (`factories.ts:10-16`). `ProjectClient` then falls back to `unpackProject` on the main thread (`projectClient.ts:17`); `AnalysisClient`/`ImportClient` do not (heavy jobs reject).
- Every worker entry imports `./engineSource` first (analysis, import, project, mesh), so the engine is configured before the shared host loads it (`engineSource.ts:1-3`, `analysisWorker.ts:1`, `importWorker.ts:1`, `projectWorker.ts:1`, `meshWorker.entry.ts:3`). The denture worker lives outside (`../denture/engine/dentureWorker.ts`).
- A job waits for `typesReady()` (saved aligner/denture types registered in THIS realm's engine) before it runs: analysis via `runAfterGeometryReady(typesReady, ...)` (`analysisWorker.ts:22`), import (`importWorker.ts:32`), project (`projectWorker.ts:9`), mesh (`meshWorker.entry.ts:10`).
- Analysis: one job per worker slot at a time, up to `analysisPoolSize()` slots (`analysisClient.ts:166-177`); keys: a new job with a key cancels a queued one and aborts a running one (reason `REPLACED`), the replaced promise resolves `undefined`, a user Cancel rejects with AbortError, a worker failure rejects with the error (`submit` `:158-164`, `start` `:195-198`).
- The model is COPIED when a job starts, not when queued (`transferableCopy`, `analysisClient.ts:45,182`) and transferred to the worker; the scene keeps its own arrays. Only six kinds pass the shared `TriangleGate` as `admit` (`place`, `dental-place`, `dental-region`, `dental-retune-place`, `dental-tilt-scan`, `dental-confirm-tilt`; `analysisClient.ts:190`); `dental-orient`, `dental-risk`, `flat-base`, `drop-collapsed` and `check` are never gated.
- Each analysis job has a 10-minute ceiling (`ANALYSIS_TIMEOUT_MS`, `:37`) unless the caller gives `timeoutMs` (`:158` doc: batch detection). Import has 5 minutes (`importClient.ts:9`); import and project workers are `per-job` (terminated when the job settles), so no memory persists between imports.
- Progress is throttled to one message per 60 ms except the final (`analysisWorker.ts:19,26`, `importWorker.ts:38`).
- STL is read in 16 MiB slices so the whole file is never in memory (`importWorker.ts:12,18-21`); Rust streams are freed on error (`importWorker.ts:24-25`, `stlSession.ts:36-49`).
- The health verdict is computed on the FULL-RESOLUTION welded mesh, never the display copy, and only the 7-field `ImportDiagnosis` crosses the boundary (`importWorker.ts:55-66`, `prepareImport.ts:78-90`).
- Display copy only for `meshTier === 'heavy'`, decimated to `TRIANGLE_BUDGET[runtime]/2`; a pick index is built for the mesh actually drawn (`display ?? mesh`) and registered main-side keyed by that `positions` array (`prepareImport.ts:53-56`, `importWorker.ts:54`, `importClient.ts:35-39`).
- Error codes cross the boundary as `code`+`vars` (serveTask) and are re-wrapped on the client: `ProjectClient.rebuilt` rebuilds `ProjectFileError`/`ProjectTooLarge` (`projectClient.ts:33-39`); `codedJobError` maps `CapacityError`/`PlateFullError`/`WorkerTaskError` to `CodedError` (`jobErrors.ts:21-32`).
- Every `AnalysisTask['kind']` has a failure vocabulary: `VOCABULARY` is typed `{[K in AnalysisTask['kind']]}` so a new kind does not compile until classified (`analysisJobVocabulary.ts:35`).

## Side Effects
- Spawns Web Workers (via `factories.ts`), posts messages, transfers `ArrayBuffer`s (sender's views become empty: `analysisClient.ts:185`, `importClient.ts:29`, `meshes[].positions/indices` handed to `weld`).
- Allocates and frees Rust/wasm objects in the worker (`take_positions()/take_indices()` then `free()`); `drop-collapsed` calls `geometryNow()!` (non-null assertion; assumes ready, `analysisWorker.ts:35`).
- Module state: `pickIndexes.ts` `WeakMap<Float32Array, PickIndexData>` (main thread). Module-top `serveTask(...)` runs on import of a worker file, so importing a worker body from the main thread would install a message handler and pull the engine into the main bundle.
- `ProjectClient` and `AnalysisClient` report to the shared job-activity registry (`@mixo-geocore/host/workers/jobActivity`) with labels.

## Cross-Module Interactions
- Depends on (ENGINE BOUNDARY, `@mixo-geocore/...` = `vendor/mixo-geocore/*`): `host/workers/WorkerTask` (`WorkerTask`, `WorkerLike`, `REPLACED`, `WorkerTaskError`, `WorkerJobError`), `host/workers/serveTask` (`serveTask`, `transferable`), `host/workers/geometryClient` (`configureGeometry`, `geometryNow`, `GeometryEngine`), `host/workers/jobActivity` (`JobLabel`, `JobActivity`), `host/workers/meshWorker` (`setMeshWorkerReady`), `host/core/{jobs,jobGate,budget,repairMesh,removeDegenerate,vec3}`, `host/supports/jobRunner` (`runCheckJob`, `runPlacementJob`), `host/dental/{placement,dentalOrient,dentalRegion,dentalTilt,tuning}`, `host/geometryVersion.js` (`runAfterGeometryReady`), `editing/errors`, `editing/project`, and the wasm via `../../vendor/mixo-geocore/pkg-browser/mixo_geometry_wasm_bg.wasm?url` + `@mixo-geocore/engine` (`engineSource.ts:4-5`). The engine ABI is version-pinned: `HOST_GEOMETRY_VERSION = 71` (`vendor/mixo-geocore/host/geometryVersion.js:114`) must equal Rust `engine_version()` or a `GeometryVersionMismatch` is thrown; `SOURCE.json` records `engineVersion: 71` and every file's sha256 (`npm run vendor:check`).
- Depends on (app): `../state/{project,projectFile,import,diagnosis}`, `../core/import/stlHeader`, `../dentalTypes/typesReady`, `../dental/{confirmTilt,areaRisk}`, `../anyModel/{layFlat,flatBaseJob}`, `../denture/engine/dentureWorker.ts`, `../i18n`.
- Used by: `src/App.tsx` and `src/components/*` hooks (`useImportFiles`, `useBatchDetect`, dental flow hooks), `src/autoGen`, `src/components/{useExport,useImportFiles,useRegenerate,useSupportBuilds,useSupportChecks}.ts` (`codedJobError`), `src/components/JobActivity.tsx` (`analysisJobVocabulary`), `src/components/viewport/sessionMesh.ts` (`pickIndexFor`); the analysis client is created lazily in `src/App.tsx:469`, and `createMeshWorker` only in `src/App.tsx:467-468` (the preview and export `SupportMeshClient`s; `src/supports/*` creates no worker).
- Shared state / events: no reducer actions; results are applied by callers as scene commands. Message protocol (geocore `WorkerTask.ts` header): request `{id, type:'run', payload, revision?}`, replies `progress` (any number), then one `done` or `error {message, code?, vars?}`; a reply with a different `revision` rejects `'stale'`. Job labels/errors are shown by the background-work list (`src/components/JobActivity.tsx`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| README: "the client never sends a second job before the first lands" | IMPLEMENTED per slot | `analysisClient.ts:168-175` only starts a job on a slot with no `job`; with pool size up to 3 the CLIENT has up to 3 jobs in flight, each on its own worker |
| README: "the project worker lives only while a file is read" | IMPLEMENTED | `projectClient.ts:16` `mode: 'per-job'` |
| Replacing a running analysis job stops it at once (worker replaced) | INTENDED | `analysisClient.ts:136` aborts; actual termination is inside geocore `WorkerTask` (persistent-worker abort replaces the worker per its header); not read here |
| A job for an older `revision` is dropped | ASSUMED | AnalysisClient passes no `revision` (`start` options `:184-194`); staleness is each caller's responsibility after the await |
| `AnalysisClient` pool never starves a keyed job | ASSUMED | `pump` serves FIFO; `cancel(key)` is called inside `submit` before enqueue (`:159`) so a re-submit loses its queue position |
| `dentalRegion`/`dentalOrient` use an orphaned doc comment | DIVERGES (cosmetic) | a stray `/** "Any model": ... */` precedes `dropCollapsed` at `analysisClient.ts:82-83` and is not attached to `flatBase` |
| `README.md` "mesh" row: builds are cut/replaced like analysis jobs | DIVERGES | `core/README.md` says a running mesh build is NEVER cut since 2026-12-03 (finishes undelivered, next runs on the warm worker); analysis jobs still ARE cut |
| `jobErrors.rebuiltJobError` handles every stored code | ASSUMED | handles `timeout|crashed|restarted|stale|unavailable`, else `WorkerJobError` (`jobErrors.ts:36-39`) |
| Pick index is built from the drawn mesh | IMPLEMENTED | `importWorker.ts:54`, `importClient.ts:37` |
| Engine is consumed as built; this folder never edits `vendor/` | IMPLEMENTED | `engineSource.ts`; hash gate `npm run vendor:check` |

## Open Questions
- `ImportClient` and `AnalysisClient` have no main-thread fallback; what does the app show on a browser without `Worker` (only the `unavailable` code path is documented)?
- `AnalysisTask` kinds `dental-risk` and `flat-base` run synchronously in the worker with no progress calls; are they covered by the 10-minute ceiling only?
- The gated-kind list at `analysisClient.ts:190` is a hand-written chain of `===`; nothing ties it to `AnalysisTask` the way `VOCABULARY` is tied, so a new heavy kind is ungated by default.

## Verification
- Run: `npx vitest run src/workers` (contract tests: `analysisClient.test.ts`, `projectClient.test.ts`, `jobContract.test.ts`, `resultPath.test.ts`, `*Parity.test.ts` against the real engine); engine integrity: `npm run vendor:check`
