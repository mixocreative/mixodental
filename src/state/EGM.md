# Scene state, project file, history (`src/state`)

## Overview
The authoritative, serialisable scene. A `PrintScene` of `PrintUnit`s is plain data (no methods); `reduceScene` is the one reducer that
changes it, `sceneNormalize.ts` is the one gate that validates and deep-copies anything not produced by the reducer, and `history.ts`
wraps both into snapshot undo/redo. `projectEncoding.ts` + `projectFile.ts` turn the scene into the `.mixodental` file (gzip'd JSON,
typed arrays as base64) and back. The app holds the history in one `useReducer` in `src/App.tsx` (`historyReducer`); nothing is persisted
automatically (no autosave). Saving, undo and worker results all rely on the scene being data. Legacy human notes: `./README.md`
(not modified).

## Interface
- `project.ts` (493 lines): types `PrintUnit` (`:38`), `PrintScene` (`:151`), `SceneCommand` (`:162`, ~30 variants), `SupportSettings`, `SupportMesh`, `ContactSettings`, `JSON*`; `emptyScene`; `reduceScene(scene, command)` (`:226`); re-export `identityTransform` from geocore.
- `sceneNormalize.ts`: `normalizeScene` (`:27`), `normalizeUnit(unit, copyMesh=true)` (`:59`), `normalizePlacement`, `normalizeSupportMesh`, `normalizeContactSettings`, `cloneTransform`, `normalizeVector`, `cloneDentalPolicy`, `cloneDentalStamp`, `cloneSurfacePath`, `normalizeJsonObject`, `cloneJsonValue`. Private gates: `migrateRemovals`, `diagnosisField`, `revisionsField`.
- `history.ts`: `SceneHistory {past, present, future, open?}`, `createSceneHistory`, `HISTORY_LIMIT=100` (`:18`), `withSceneCommand(history, command, coalesce?)` (`:44`), `cancelSceneEdit`, `canUndo(history, floor?)`, `replaceScene`, `restoreScene`, `undoScene`, `redoScene`, `sameData`, `HistoryAction`, `historyReducer` (`:105`), `serializeSceneHistory`/`deserializeSceneHistory`.
- `projectEncoding.ts`: `serializeScene`, `deserializeScene`, `sceneJsonReplacer`, `sceneJsonReviver` (`:63,70`).
- `projectFile.ts`: `PROJECT_APP='mixodental'`, `PROJECT_VERSION=2`, `PROJECT_EXTENSION`, `isProjectFile`, `encodeProject`, `decodeProject` (`:28`), `packProject` (gzip when `CompressionStream` exists), `unpackProject(file, triangleLimit=refusalLimit('web'))` (`:100`), `sceneBuffers`, `triangleCountOf`, `sameUnits`, `projectFileName`, `PROJECT_BYTES_PER_TRIANGLE=100`.
- `import.ts`: `ImportedMesh`, `RawMesh`, `gltfRawMeshes` (three.js edge), `placeImportedUnits(imported, existing, {lift, createId})` (`:71`).
- `revisions.ts`: `Revisions`, `staleTools`, `supportsNeedReplanting`, `stamped(revisions, tool, done)`. `tools.ts`: `ToolId`, `TOOL_ORDER = [orient, rim, area, supports]`, `toolsFor(denture)`. `rotation.ts`: `rotationChanged`, `turnsAboutVertical`, `reorients`. `stepKind.ts`: `stepKind(before, after)`. `diagnosis.ts`: `ImportDiagnosis`. `meshExtras.ts`: `setDisplayMesh`/`displayMesh` (WeakMap). `overhangMigration.ts`: `migrateOverhangAngle`. `runtime.ts`: `detectRuntime`, `memoryInfo`.

## Invariants
- Reducer is pure and returns the SAME scene object for a no-op (`withSceneCommand` relies on `present === history.present` to add no history entry, `history.ts:46`). Examples: unknown unit id (`updateUnit`, `project.ts:481-484`), `manual/move` on a missing tip (`:343-350`), `zones/add` with no stamps.
- Units are immutable: every change makes a new object (downstream caches key on unit identity; `plate/buildViews.ts:32` compares by identity).
- Validation lives in `sceneNormalize.ts`, which imports only TYPES from `project.ts` (runtime import would be a cycle; header `sceneNormalize.ts:5-6`). Bad data throws `TypeError` and is refused rather than opened half-empty.
- A field whose gate can reject a present value must be taken OUT of the `...rest` spread first (`normalizeUnit`, `sceneNormalize.ts:59-65`); `diagnosis`, `revisions`, `rimDraftSeeded`, `file`, `orientChosen`, `anyModel` follow this. Labels (`diagnosis`, `revisions`, `file`) are DROPPED when malformed; engine-bound data (`rimDraft`, `dental`, meshes) throws.
- A saved `diagnosis` is kept only if `triangles` equals the mesh's triangle count (staleness check, `sceneNormalize.ts:131-132`).
- Revisions record only "which tool's accepted work is newer"; stale = below the max revision anywhere ABOVE it in `TOOL_ORDER` (`revisions.ts:43-56`). `rim/set` does NOT stamp (draft is not accepted work, `project.ts:404-415`); `dental/set` stamps rim and area together unless `settingsOnly` (`:372-388`).
- A re-orient (rotation changed AND not a pure turn about plate-vertical Y) clears supports, placement, `manual`, `deleted`, `contactSettings` in one place: `transform/set` (`project.ts:304-320`, `rotation.ts:62`). A vertical-only turn keeps the build and stamps nothing.
- `selection/set` drops ids that are not in the scene (`project.ts:252-269`).
- History: `past` capped at 100 (`history.ts:18,53`); a coalesce key merges consecutive commands into one step and an edit that ends where it began leaves no step (`:48-52`); `cancelSceneEdit` only acts when `history.open` matches (`:58-62`).
- File format: version 2 writes base64 typed arrays; the reviver still reads the old `values` shape; a typed-array node with no payload throws rather than becoming an empty array (`projectEncoding.ts:76-95`). A file newer than `PROJECT_VERSION` is refused with `ProjectFileError('newer')` (`projectFile.ts:38`). Oversize is refused by BYTES before parsing/inflating (`unpackProject`, `inflate`).
- `assertSoundMeshes` rejects non-whole triangles, non-finite coordinates and indices past the last vertex before normalising (`projectFile.ts:50-60`).
- Layering: `state/` must not import `src/deck/` (`../deckBoundary.test.ts`); three.js only in `import.ts` (`../threeBoundary.test.ts:15`).

## Side Effects
- None on disk or network from the reducer/history. `meshExtras.ts` keeps a module-level `WeakMap` of display copies keyed by source-mesh object. `import.ts` reads three's scene graph (`updateMatrixWorld`, traverse) when importing glTF. `projectFile.ts` uses `CompressionStream`/`DecompressionStream`, `Blob`, `Response`. `runtime.ts` reads `import.meta.env`, `navigator`, `performance.memory`.
- `projectWorker.ts` (in `../workers`) runs `unpackProject` off-thread and transfers the scene's buffers (`sceneBuffers`).

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/state/transform` (`ModelTransform`, `identityTransform`, `applyTransform`); `host/core/analysis/types` (`TriangleMesh`, `PlacementResult`, `SupportPoint`); `host/core/supports/settings` (`parseShapeOverride`, `defaultSupportSettings`); `host/core/supports/zones`; `host/dental/{dentalPolicy,tuning,alignerProfiles}` (`cloneDentalPolicy` resolves aligner profile ids against the engine's registry, `sceneNormalize.ts:241-245`); `host/supports/contactEdits` (`rekeyPoints`, `contactsHiddenByMarkers`, `remapDeleted`, used by `migrateRemovals`); `host/core/budget` (`refusalLimit`); `@mixo-geocore/editing/project` (`ProjectFileError`, `ProjectTooLarge`), `editing/types` (`StepKind`). App modules: `../denture/state/{dentureState,dentureRim,caseFlip}` (normalisers; so `state` already depends on `denture`), `../core/surfacePath/path`.
- Used by: ~60 modules import `state/project` (App shell, items, deck, dental, denture, supports, components); `history.ts` -> `App.tsx`, `autoGen/useAutoGen.ts`; `projectFile.ts` -> `App.tsx`, `components/{openProject,useProjectFile,StartScreen}`, `../workers/projectWorker.ts`, `projectClient.ts`; `import.ts` -> `../workers/{importProtocol,prepareImport,importClient}.ts`; `stepKind.ts` -> `App.tsx` only; `revisions.ts` -> `components/useExport.ts` (export gate `supportsNeedReplanting`); `tools.ts` -> `App.tsx`, `revisions.ts`, `sceneNormalize.ts`; `runtime.ts` -> `components/{appShared,useImportFiles,useRegenerate}`; `meshExtras.ts` -> viewport (`UnitObject`, `BabylonObjectViewport`), `useImportFiles`, `items/{CardShot,useThumbnails}`; `diagnosis.ts` -> `../workers/analysisProtocol.ts`, `prepareImport.ts`, `items/rowState.ts`.
- Shared state / events: scene commands (`SceneCommand` union) dispatched through `HistoryAction {type:'command'}`; `replace` (open project), `restore` (dental step restore), `cancelEdit`, `undo`, `redo`. Engine boundary note: geocore's `host/state/projectTypes.ts` carries a REDUCED copy of `PrintUnit`/`PrintScene`/`SceneCommand` ("the reducer itself lives in the app"); geocore functions (`arrangeOnPlate`, `unitSupports`, `export`) accept it structurally, so a new app-only field is invisible to them and a geocore-side command list can lag (`../plate/plateLayout.ts:81` casts `result.commands as SceneCommand[]`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| README: "Nothing in this folder imports from `src/components` or `src/workers`; `src/core/imports.test.ts` enforces it" | DIVERGES | no non-test import of components/workers found; but `imports.test.ts` scans `src/core` only. The enforcing tests are `../deckBoundary.test.ts` (no `deck`) and `../threeBoundary.test.ts` (three). `weldParity.test.ts:7` imports `../workers/stlSession` (test only) |
| README "A new field on PrintUnit needs a default, a `normalizeUnit` line and a `stepKind` decision" | INTENDED | `normalizeUnit` spreads unknown fields through `...rest` (`sceneNormalize.ts:65-66`), so an ungated new field is copied unchecked and still saved. Nothing enforces the rule |
| `rimDraft` is saved with the project and re-validated on load | IMPLEMENTED | `project.ts:79-88`, `sceneNormalize.ts:66-70` |
| `unit/restore` replaces a unit exactly as given | IMPLEMENTED, UNVALIDATED | `project.ts:237-240` stores `command.unit` WITHOUT `normalizeUnit`; callers are `App.tsx:510` (puts a worker-cleaned `source` and `diagnosis` on the unit, no TypeError gate) and `App.tsx:2029` (earlier snapshot). Safe only if callers pass already-normalised data |
| Re-orient clears supports and hand work in one place | IMPLEMENTED | `project.ts:304-320`; guard `rotation.test.ts` |
| Undo floors are by snapshot identity, so the cap cannot break them | IMPLEMENTED | `history.ts:65-72` |
| Project files above the limit are refused before parsing | IMPLEMENTED | `projectFile.ts:100-109`, `:77-97` |
| Typed-array encoding doubles headroom but a project is still ONE JSON string (~57 models) | INTENDED (documented debt) | `projectEncoding.ts:30-33` |
| Byte order of typed arrays is little-endian only | ASSUMED | `projectEncoding.ts:35-38` states it, nothing checks it on read |
| `migrateRemovals` is a no-op on already-keyed units | INTENDED | `sceneNormalize.ts:36-58` comment; runs on EVERY `normalizeUnit` call (each snapshot, each load) with a Rust re-key, cost not measured here |
| `normalizeScene` is cheap enough per command | ASSUMED | `reduceScene` normalises only the touched payloads, but `serializeSceneHistory`, `encodeProject`, `createSceneHistory` normalise every unit and copy meshes |
| `cloneJsonValue` accepts `undefined` fields in `manual`/`zones` | DIVERGES (trap) | it throws on `undefined` (`sceneNormalize.ts:378`); a point with an `undefined` property would refuse the whole scene |
| Format bump 1 -> 2 prevents older builds opening new files as empty plates | IMPLEMENTED | `projectFile.ts:9-18,38` |

## Open Questions
- Should `unit/restore` normalise (`normalizeUnit(command.unit, false)`)? It is the only unit-carrying command that skips the gate.
- `serializeSceneHistory`/`deserializeSceneHistory` have no consumer outside `history.ts` and its tests (grep of `src`): dead API or reserved for a future autosave?
- Where is `ProjectFileError('damaged')` from a failed `normalizeScene` shown differently from `TypeError` thrown mid-session by the reducer? An invalid command throws inside `useReducer`.
- The documented 57-model ceiling: is there a guard on project size at SAVE time (string length), or only at open?

## Verification
- Run: `npx vitest run src/state` (includes `project.test.ts`, `projectFile.test.ts`, `history.test.ts`, `revisions.test.ts`, `rotation.test.ts`); boundaries: `npx vitest run src/deckBoundary.test.ts src/threeBoundary.test.ts`
