# Dental flow (`src/dental`)

## Overview

The aligner (and retainer) job as a state machine registered into the shared editor of `@mixo-geocore/editing` as the
`dental` edit mode. Stages are `aligner` (Step 1: file, orientation, print angle) -> `area` (Step 2) -> `review` (Step 3),
plus `rim` (rim define mode). Since round 39 the rim is also an aligner's Step 1 ("Rim - 1 / 4") in Prepare, and in Edit
(session `dentalEditing`) it is a detour with Cancel/Done. The same session also drives a denture's two steps
(`stageAfterOrientation` sends a denture from `aligner` straight to `review`).
This folder holds: the mode registration (`editingMode.ts`), its session vocabulary (`dentalSession.ts`), the pure reducer
(`dentalReducer.ts`), the step predicates (`dentalPredicates.ts`), the whole button registry (`dentalCommands.ts`), and a
set of pure helpers read by the hooks in `src/components/useDentalFlow.ts` and by the deck's auto-gen (`stages.ts`,
`flow.ts`, `confirmTilt.ts`, `areaRisk.ts`, ...). Per-step UI lives in the subfolders. Engine calls go through
`@mixo-geocore/host/*`. Legacy input read (not modified): [`README.md`](./README.md) (same folder in the repo).

## Interface

Subfolders (each has its own contract): [`./rim/EGM.md`](./rim/EGM.md) (rim define mode), [`./area/EGM.md`](./area/EGM.md) (Step 2),
[`./supports/EGM.md`](./supports/EGM.md) (Step 3 dock), [`./editing/EGM.md`](./editing/EGM.md) (mode tests + fixture).

Mode and session:
- Importing `editingMode.ts` runs `registerEditMode({ id: 'dental', ... })` (`editingMode.ts:39`) and, through `import './dentalCommands'`, `registerCommands({...})`; nothing is exported from it. Keys: `keys` handler (`:89`); gestures `dentalGesture`/`areaGesture` (`:19-37`); statuses `gestureStatus` (`:52`).
- `dentalSession.ts` is types only: `DentalStage` (`:20`), `DentalAligner`, `DentalNotice` (`:29`), `DentalEvent` (`:50`, 25 members), `DentalGesture` (`:172`), plus `declare module` blocks adding `EditSession` fields (`dentalStage, dentalProfile, dentalAligner, dentalNotices, dentalProposal, dentalRadius, dentalFinished, dentalUnitId, dentalRimSelected, dentalRimSnap, dentalEditing, dentalRimCase`, `:187-230`), `UiState` fields (`:247-292`) and command ids (`:238-246`).
- `reduceDental(state, event, kit)` and `isDentalEvent(event)` (`dentalReducer.ts:17,10`); `DENTAL_EVENTS` set (`:11-13`) must list every `DentalEvent['type']` (25 each, checked by hand).
- Predicates (`dentalPredicates.ts`): `acceptsDentalDrop`, `reviewing`, `area`, `rim`, `drawingRim`, `isRimStep`, `rimStepKeeps`, `detour`, `editing`, `flipBlocked`, `scanBlocked` (a denture's scan reason: "Wait…" only while not ready or busy, and after a failed or cancelled scan the line that names Free transform and Next - cia MD-10).
- Commands: `reviewWayOn()` (`dentalCommands.ts:49`); registered ids `supports.dentalAuto`, `dental.useDetected|next|generate|back|finish|export|addAnother|editDone|edit.area|edit.angle|rim.enter|rim.snap|close|clear|deletePoint|done|drawByHand|detect|denture.flipFront|flipTeeth|tool.paint|erase|add|select` (`:74-376`).

Pure helpers:
- `stages.ts`: `alignerSettings` (`:55`), `presetCommands` (`:85`), `tiltScanSettings` (`:114`), `acceptedPolicy` (`:133`), `settledPolicy` (`:156`), `acceptCommands` (`:162`), `matchesApplied` (`:172`), `applyRecipeCommands` (`:200`), `recipeStructure`, `reviewStructureOf` (`:225`), `manualAreaCommands` (`:238`), `turnCommands` (`:250`), `orientOutcome` (`:292`, type `OrientOutcome` `:270`), `confirmOrder` (`:319`), `dentalLabelCommands` (`:344`).
- `flow.ts`: `manualEditCounts`, `backNeedsConfirm`, `keptDentalWork` (`:52`), `keepsManualArea` (`:72`), `discardManualCommands`, `backEntersOrient` (`:100`), `opensAtSupports` (`:129`), `opensAtArea` (`:142`), `backLosesWork`, `backCommands` (`:165`), `exitNeedsConfirm` (`:198`), `exitCommands` (`:231`), `startsDentalStep` (`:256`), `rowOfPose` (`:266`).
- `confirmTilt.ts`: `confirmPick(input, rotations)` (`:66`), `buildDentalAt` (`:39`), `confirmHolds` (`:55`), `dentalFrameAt`, `CONFIRM_RETRIES = 2`.
- `areaRisk.ts`: `areaRisks(job, engine?)` (`:126`), `permittedFaces`, `outsideLowPoints`. `manualArea.ts`: `manualAreaPolicy`, `manualAreaFaces`, `DetectedAreaExistsError`.
- `diagnose.ts` (`diagnose(mesh, input, profile, revision)`), `orientationEvidence.ts` (`orientationEvidence`, `orientationLayers`, `NO_EVIDENCE`), `angleEvidence.ts` (`angleEvidence(scan, index)`, `RULE_WORDS`), `supportPreset.ts` (`dentalSupportSettings`, `dentalStructureOf`), `stepCount.ts` (`ALIGNER_STEPS`, `DENTURE_STEPS`, `stepNumber`), `step1View.ts` (`isOrientationStep`, `shownProblems`, `NO_SUPPORT_MESHES`), `stepPanelInset.ts` (`stepPanelInset`, `measuredDockInset`), `sideAnchors.ts` (`sideAnchors`, `SIDE_WORDS`), `adjustMemory.ts` (`adjustRemembered`, `rememberAdjust`).

## Invariants

- Every reducer case guards on the current mode/stage and otherwise returns `state` unchanged (e.g. `dentalOriented` only when `stage==='aligner' && aligner==='loading'`, `dentalReducer.ts:38-41`); a stale async result therefore cannot move the flow.
- `startDental` takes effect only from mode `off` and clears `dentalEditing` (`:19-23`); `resume: true` keeps `dentalFinished` so reopening another row of the same case does not lose finished marks.
- Esc is a ladder that never leaves the flow: selection clears, then tool returns to Select, then `dental.back`; inside Edit's Done screen Esc does nothing (`editingMode.ts:98-130`). `dental.exit` is not used by Esc.
- Exit and Back destroy work only after a confirm when there is any to lose: `exitNeedsConfirm` (`flow.ts:198`), `backLosesWork` (`:152`). For an ALIGNER Back from Step 3 goes to Step 2 and keeps supports; only a denture lands on the orient stage and loses them (`backEntersOrient`, `flow.ts:100`; reducer `backDental` `dentalReducer.ts:176-180`).
- A re-accepted orientation carries over painted stamps, tuning and region of the same kind AND profile only (`keptDentalWork`, `flow.ts:52-57`); the region returns only if the angle did not move (`settledPolicy`, `stages.ts:156`).
- A hand-drawn or painted area is never overwritten by detection: `keepsManualArea` (`flow.ts:72`); auto-gen refuses such a card (`../autoGen/eligibility.ts:111`).
- `stages.ts` is the ONE implementation of stage decisions for both the interactive flow and auto-gen (`../autoGen/pipeline.ts:6-9`); neither restates a rule.
- Comments in `dentalCommands.ts` must contain no single-quoted runs: `i18n.test.ts` scrapes them as UI strings (`dentalCommands.ts:46,71`).
- `dental.finish` and `dental.export` are mutually exclusive via `flowEndsAtExport()` (`dentalCommands.ts:160,177`).
- `editsSupports`/`selectsTips` are `review` and `area` respectively (`editingMode.ts:45-47`).

## Side Effects

- Registration at import: `registerEditMode` and `registerCommands`/`registerStepHints` mutate the shared registries in `@mixo-geocore/editing` (`editingMode.ts:39`, `dentalCommands.ts:379`). `main.tsx:3` and the test setup import `./dental/editingMode` before the first session.
- `adjustMemory.ts` reads/writes browser `sessionStorage` key `mixodental.<kind>.adjustOpen` in try/catch (`:8-24`).
- Engine calls (synchronous, via host session): `diagnose.ts` (`session.diagnose`), `orientationEvidence.ts` (`orientDentalAligner`, `diagnose_orientation`), `confirmTilt.ts` (`runSupportJob`, `filterDentalPlacement` - runs in the analysis worker), `areaRisk.ts` (`withDentalMesh`, `runPlacementJob`), `manualArea.ts` (`dentalInternals().manual_dental_area_from_stamps`).
- `stepPanelInset` reads `window.innerWidth` when no width is passed (`stepPanelInset.ts:13`).
- Everything else in the helpers is pure (scene commands are returned, never dispatched).

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/*` (session, modes, commands, gesture, keys, arrange, landing) and `@mixo-geocore/host/dental/*` (policy, tuning, tilt, orient, label, engine); `../denture/state/dentureStages.ts` (`stageAfterOrientation`, `stageBeforeSupports`, and `DentalStage` flowing back via `dentalSession.ts`), `../denture/jobKind.ts` (`isDentureJob`), `../denture/state/dentureCommands` (registers `dentalKind` on `UiState`, imported by `dentalCommands.ts:7`), `../denture/kindText`, `../state/project.ts` (`PrintUnit`, `SceneCommand`), `../recipes/supportRecipe`, `../scenes/sceneMap.ts` (`flowEndsAtExport`), `../bench/benchScene` (`onBench`).
- Used by: `src/App.tsx` (wires nearly everything: `flow`, `stages`, predicates, `useRimDrawing`, `useAreaPainting`, `useSupportsStep`, `stepPanelInset`); `src/components/useDentalFlow.ts` (`flow`, `stages`, session types); `src/components/DentalBar.tsx`, `DentalSteps.tsx`, `OrientationBar.tsx` (session types, `stepCount`, `areaRisk`); `src/autoGen/pipeline.ts` and `useAutoGen.ts` (see [`../autoGen/EGM.md`](../autoGen/EGM.md)); `src/denture/steps/orient/useDentureOrient.ts` (`flow`, `stepPanelInset`, `sideAnchors`); `src/items/stageMarks.ts` (`stepCount`); `src/workers/analysis*.ts` (`confirmTilt`, `areaRisk` jobs); viewport (`step1View`, `areaRisk`, `orientationEvidence`); `typelab/` (`orientationEvidence`, `sideAnchors`); `scripts/` (`diagnose`, `supportPreset`).
- Shared state / events: session events listed in `DentalEvent`; scene commands emitted by helpers (`dental/set|clear`, `supports/remove|clear-manual`, `rim/clear`, `transform/set`, `settings/set`, `unit/orientChosen`, `denture/clear`, `dentureRim/set`, `dentureFlip/set`); session fields above; `UiState` flags set in `App.tsx:1873` (`dentalAlignerReady`, `dentalTiltBusy`, `dentalProposed`, `dentalPreviewReady`, `dentalReviewReady`, `dentalBuildFailed`, `dentalRim*`, `dentalKind`, `anyModel`). Related contracts: [`../supports/EGM.md`](../supports/EGM.md), [`../anyModel/EGM.md`](../anyModel/EGM.md) (`supports.dentalAuto` is disabled on an Any model unit).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Back from an aligner's Step 3 reaches Step 2, not the orient step | IMPLEMENTED | `dentalReducer.ts:176-180`, `flow.ts:100-102` |
| An Esc never destroys work (last rung is `dental.back`, not exit) | IMPLEMENTED | `editingMode.ts:128-129` |
| Reducer is pure and testable alone | INTENDED | `dentalReducer.ts:1-3`; no test imports it directly (reached via the registry) |
| README: `flow.ts` is "which stage follows which for a profile" | DIVERGES | `flow.ts` has no stage-order function; order is `stageAfterOrientation`/`stageBeforeSupports` in `../denture/state/dentureStages.ts:11,14`, and a fixed list in `stepCount.ts:16-18` |
| `useAreaPainting.ts` says the `setDentalTool` rule lives in `dental/editingMode.ts` | DIVERGES | the case is `dentalReducer.ts:55` since the 2026-12-05 split |
| `dentalReducer.ts:46-50` comment on `dentalRimNeeded` | DIVERGES (comment is cut mid-sentence: "aligner while the operator is still drawing it.") | `dentalReducer.ts:46-50` |
| A floating doc comment in `dentalSession.ts` describes "Rim define mode's two tools" | DIVERGES (stale; rim mode has one tool) | `dentalSession.ts:21-25` vs `dentalCommands.ts:263-280` |
| Auto-gen and the editor make identical supports because both call `stages.ts` | IMPLEMENTED for the calls; equal outcome ASSUMED beyond the walk's count check `x0p` | `../autoGen/pipeline.ts:6-9`; `scripts/walk.mjs` x0p |
| Hand-drawn rim counts as manual area so Exit asks first | IMPLEMENTED | `flow.ts:205` (`isManualArea(unit.dental)`), `rim/useRimDrawing.ts:202` |
| `typeHasSides`-style Flip guard prevents a dead Flip button | IMPLEMENTED | `dentalPredicates.ts:46-50`, `dentalCommands.ts:207-221` |
| `stepPanelInset` covers only Step 3/review | IMPLEMENTED (and the denture's Step 2 is also `review`) | `stepPanelInset.ts:12`; `../denture/state/dentureStages.ts:11` |
| `ui.dentalKind` is a UiState field of this module | DIVERGES (declared in `../denture/state/dentureCommands.ts:19` and re-declared inline in `rim/rimStepText.ts:27`, not in `dentalSession.ts`) | those two sites |
| Confirm tries at most 1 + 2 tilts | IMPLEMENTED | `confirmTilt.ts:21,67` |
| Painting can never replace a detected area | IMPLEMENTED in `manualAreaPolicy` (throws) but callers pass `false`/`detectedArea=false` | `manualArea.ts:22-24`; `rim/useRimDrawing.ts:202` (the "detected" case is guarded by session `rimCase`, not by this check) |
| `adjustMemory` tolerates throwing storage (closed by default) | IMPLEMENTED | `adjustMemory.ts:11-23` |
| Test-only README rows (`printAngle`, `paintedArea`, `legacyArea`, `savedPolicy`, `arrange`, `tuning`) | IMPLEMENTED (only `*.test.ts` exist; their subjects are in the host) | `ls src/dental/*.test.ts` |

## Open Questions

- Which session fields does `startDental` leave stale (`dentalRimCase`, `dentalRimSelected`, `dentalRimSnap` are not reset at `dentalReducer.ts:22`)? They are reset by every way into the rim stage, but no test pins that.
- `acceptDentalOrientation` for an aligner puts `angle-none-held` / `angle-check-failed` notices only through the event payload; is any path that sets `dentalStage: 'area'` without them (`openDentalArea`, `editDentalArea` clear notices to `[]`) meant to forget an earlier failed angle check?
- `confirmPick` builds up to three full supports for a pick; its cost is bounded by `CONFIRM_RETRIES` but not by time. Is a timeout owned by the worker client, not here?
- `DENTAL_EVENTS` is a hand-written duplicate of the `DentalEvent` union; nothing fails if one is added to the union and not the set (the reducer `switch` has no `default`, so TS checks the union, but `isDentalEvent` would silently refuse the new event).

## Verification

- Run: `npx vitest run src/dental` (top-level helper tests plus `editing/`, `rim/`); full gate: `npm run vendor:check && npm test && npm run screens && npm run build && npm run perf:check && npm run walk`.
