# "Any model" lay-flat (`src/anyModel`)

## Overview

"Any model" is a card answer with no dental type (owner, 2026-11-30; Fable and Codex rounds 21/23/29/32/33): detect the
largest flat face, put it on the plate, then support the whole model with the plain editor's Generate (zones only
subtract). This folder is the Lay flat half: the engine's flat-base Orient graph (`layFlat.ts`), the analysis-worker job
that runs it (`flatBaseJob.ts`), and the hook that previews the face and turns the model (`useLayFlat.ts`). The card-level
behaviour (`PrintUnit.anyModel = 'any' | 'flat'`, the card's keys, its percentage) lives in `App.tsx` and `src/items/`.
Legacy input read (not modified): [`README.md`](./README.md) (same folder in the repo).

## Interface

- `FLAT_BASE_GRAPH` (`layFlat.ts:22`): three nodes `FLAT` (`flatRegion`) -> `FR` (`boxFrame`) -> `POSE` (`setBottom`), outputs `{ frame: 'FR', pose: 'POSE' }`.
- `FlatBase` = `{kind:'flat', up, lean, across, areaMm2, protrusionMm, faces} | {kind:'refused', code}` (`layFlat.ts:38`).
- `rotationFromPose({ up, lean }): Vector` - XYZ Euler (radians) turning `up` to +Y and `lean` to +X (`layFlat.ts:67`).
- `ANY_RUN_STEPS = 2` (`layFlat.ts:35`): lay flat, then place; the card's percentage counts steps.
- `flatBase(mesh): FlatBase` (`flatBaseJob.ts:14`): runs in the analysis worker.
- `useLayFlat({ analysis, sceneRef, dispatch, setStatusMessage })` -> `{ layFlat(unitId): Promise<boolean>, preview(unitId), endPreview(), previewed: LayFlatPreview | undefined }` (`useLayFlat.ts:31`); `LayFlatPreview = { unitId, mask: Uint8Array }` (`:11`).

## Invariants

- The engine graph slot is put back to the default (`setOrientGraph(null)`) in `finally`, whatever happens (`flatBaseJob.ts:15,27-29`): a graph left set would be the next job's silent default.
- "Largest" is literal, so the turn is always said and is exactly one Undo: the turn and the `unit/anyModel: 'flat'` marker are ONE `batch` (`useLayFlat.ts:87-92`). A refusal or failure leaves the model unchanged and says so (`useLayFlat.ts:77-84,93-97`).
- One engine answer per mesh object, shared by hover preview and click: a `WeakMap<TriangleMesh, Promise>`; a job that returned nothing or rejected is forgotten so the next ask re-runs it (`useLayFlat.ts:38,43-52`).
- The answer is applied to the unit as it is WHEN THE ANSWER ARRIVES, read from the scene ref (`useLayFlat.ts:78-79`); a preview shows only if the pointer is still on the key for this model and it still has this mesh (`:55-61`).
- The flat-base pose reaches the rest of the app only through `rotationFromPose` - the same rotation convention as `core/conventions.ts`; three.js is not used (view-layer boundary, `threeBoundary.test.ts`, per the comment).
- `setBottom` refuses a base something protrudes past by more than 0.5 mm (the floor inside a cup): an engine rule, not enforced here (`layFlat.ts` header; README).
- An Any model card is outside the dental queue by construction: `purposesOf` skips `unit.anyModel` (`src/items/rowPurpose.ts:58`), and `supports.dentalAuto` is disabled while `anyModel` (`../dental/dentalCommands.ts:78`).

## Side Effects

- `flatBase` sets and clears the engine's Orient graph slot in the analysis worker realm (`flatBaseJob.ts`).
- `useLayFlat` posts a worker job `analysis().flatBase('flat-base:<unitId>', mesh, activity)` (`useLayFlat.ts:45`), dispatches `batch` of `transform/set` (+ `unit/anyModel`), sets status messages, and holds React state `previewed` plus refs `answers`, `wanted`.
- `layFlat.ts` is pure.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/host/dental/{orientGraph,dentalKind}` (`orientNodes`, `setOrientGraph`, `defaultProfileId('denture')` as the runner's required profile argument), `@mixo-geocore/host/core/{vec3,analysis/types}`, `../workers/analysisClient` (`AnalysisClient.flatBase`), `../state/project` (scene commands), `../i18n`.
- Used by: `src/App.tsx:132,471` (`useLayFlat`; `data-ui="transform-lay-flat"` in the Transform panel; `applyAnyModel`, `applyPurpose`, `anyRuns`/`cancelAnyRun`, `generateAfter` per README); `src/workers/analysisWorker.ts:10` (`flatBase`); `src/items/ItemRow.tsx:24,191` (`ANY_RUN_STEPS`); the viewport face tint (`unitTint`) receives `previewed.mask`.
- Shared state / events: `PrintUnit.anyModel`; scene commands `transform/set`, `unit/anyModel`; no session events. Related: [`../autoGen/EGM.md`](../autoGen/EGM.md) (dental queue never sees an Any model card), [`../dental/EGM.md`](../dental/EGM.md) (type picked on a worked card clears the marker and whole-model supports; `supports.dentalAuto` guard).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Graph slot restored whatever happens | IMPLEMENTED (restored to default `null`, not to the previous graph) | `flatBaseJob.ts:27-29` |
| Nothing else sets a non-default Orient graph in the analysis realm | ASSUMED (`applyTypeGraphs` is called only by `denture/engine/dentureCore.ts`) | `src/dentalTypes/typeGraphs.ts:70`; grep of importers |
| The face does not depend on how the model is turned, so hover answer = click answer | ASSUMED (the engine reads the model's own frame) | `useLayFlat.ts` header, README |
| Turn is one Undo including the marker | IMPLEMENTED | `useLayFlat.ts:87-92` |
| A refused or failed lay-flat leaves the model untouched | IMPLEMENTED | `useLayFlat.ts:77-84,93-97` |
| Preview tint drawn only for the key under the pointer | IMPLEMENTED in the hook; the pointer path is checked by walk `a12p` (the preview pane sees no pointer moves) | `useLayFlat.ts:55-61`, README |
| README: `flatBaseJob.test.ts` runs the real engine; walk `a12`/`a13`/`a12p`/`m13`/`m13c` hold the behaviours | INTENDED (tests exist: `flatBaseJob.test.ts`, `layFlat.test.ts`; walk checks not read here) | folder listing, README |
| README: "Aligner Support Production is off on an Any model unit (`dental/editingMode.ts`)" | DIVERGES (the rule is in `dentalCommands.ts:78`, moved by the 2026-12-05 split) | `../dental/dentalCommands.ts:74-80` |
| Rotation Euler decomposition equals three.js `Euler.setFromRotationMatrix` for XYZ | INTENDED (comment), covered by `layFlat.test.ts` (not read) | `layFlat.ts:58-66` |
| "Largest flat face" = largest TOTAL area within 5 degrees of the region mean normal | ASSUMED (engine-side; cited to geocore `surface/flat_regions.rs`) | README |

## Open Questions

- `flatBase` runs through the denture engine's graph runner with `defaultProfileId('denture')`; if the default denture profile id ever disappears (types are loaded dynamically by `typesReady`), does `orientNodes` fail or silently use another profile?
- `useLayFlat` ignores `base.protrusionMm` (only `areaMm2` is said). Is a non-zero protrusion that stays under the engine's 0.5 mm limit worth mentioning to the operator?
- The `answers` WeakMap is keyed by the mesh object; two units sharing one mesh object would share one answer (correct) but the activity key uses the first unit's id. Is mesh sharing between units possible?

## Verification

- Run: `npx vitest run src/anyModel` (`flatBaseJob.test.ts` needs the wasm engine); browser behaviour via `npm run walk` checks `a12`, `a12p`, `a13`, `m13`, `m13c`.
