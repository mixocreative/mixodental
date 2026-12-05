# Denture staged progress (`src/denture/progress`)

## Overview
The staged bar of the two long denture jobs (Step 1 scan, Step 2 build). The worker posts stage strings and a fraction; `stageModel` is a pure model that advances by stage, eases within a stage, never passes the next boundary, never goes back; `stagePlans` holds the plans; `phaseStages` folds the engine's generate phases into the build plan's stage strings; `StagedProgress` draws one job row's bar.

## Interface
- `StagePlan`, `StageDef`, `DENTURE_STAGE`, `SCAN_PLAN`, `BUILD_PLAN`, `stagePlanOf(labelKey)` (`stagePlans.ts:22,9,30,43,58,76`).
- `startProgress`, `observe`, `finish`, `fail`, `cancel`, `reset`, `view`, constants `EASE_CAP=0.95`, `RUNNING_CAP=0.99`; types `StageState`, `StageReport`, `StageView`, `ProgressStatus` (`stageModel.ts:60,76,92,97,102,107,109,51,53,14,31,36,12`).
- `phaseStages(post)` -> a per-build `GeneratePhaseCallback`; `PostStage` (`phaseStages.ts:16,13`).
- `stagedJobBar(row: JobRow): ReactNode` (`StagedProgress.tsx:48`).

## Invariants
- The bar fraction only rises: `Math.max(next.fraction, min(reached, boundary, RUNNING_CAP))` (`stageModel.ts:88`); only `finish` sets 1 (`:93`); `fail` and `cancel` freeze it (`:97-104`); a terminal state ignores `observe` (`:77`).
- A stage string of a later stage enters it; a string of the running or an earlier stage, or an unknown string, changes nothing (`stageModel.ts:81-82`).
- A repair round sets `repairing` and holds the bar; a later stage string clears it (`stageModel.ts:79-80`); real fractions are ignored while repairing (`:83`).
- Inside a stage the bar eases with `EASE_CAP * (1 - exp(-t/tau))`, `tau = typicalMs/2`, unless a real fraction exists (`stageModel.ts:65-69`). It never exceeds the stage's end boundary (`:86,88`).
- `phaseStages` is per build: `leftRouting` and `repairing` are closure state; `judging|finishing|writing` ends a repair and posts `checking` (`phaseStages.ts:17-44`).
- `DENTURE_STAGE` strings are the single vocabulary shared by worker, plans and tests (`stagePlans.ts:29`). The plan key `repairing` is not a bar stage (`:38-39,60`).
- A job gets a staged bar only if its label key is in `PLAN_BY_LABEL` (`stagePlans.ts:71-76`): `Orienting {name}` and `Building supports for {name}`.
- Weights: scan 15/85; build 3/6/50/7/34 (`stagePlans.ts:46-47,62-66`).

## Side Effects
- `StagedProgress`'s `useStageState` MUTATES a ref during render (`state.current = next`) and reads `Date.now()` at render (`StagedProgress.tsx:17-25`); it relies on the job list's 250 ms tick to re-render and ease.
- Calls `t()` for labels. No network, no storage.
- `phaseStages` calls `post(fraction, stage)` only.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/core/progress` (phase types), `@mixo-geocore/host/workers/jobActivity` (`JobRow`), `src/components/formatTime`, `src/i18n`.
- Used by: [engine](../engine/EGM.md) (`DENTURE_STAGE` and `phaseStages` in `dentureCore.ts:20-21,163`; stage strings in `dentureWorker.ts`); `App.tsx` and `kit/Catalogue.tsx` pass `stagedJobBar` to `JobActivityPanel`.
- Shared state / events: the activity row (`row.stage`, `row.fraction`, `row.state`, `row.label.key`, `row.cancelling`) is the only input.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Bar never goes back on a repair | IMPLEMENTED | `stageModel.ts:79-88` |
| Weights are measured shares of a build on case #1 | INTENDED | comment `stagePlans.ts:51-57`; not re-measured here |
| Comment in `stagePlans.ts` names `engine/phaseStages.ts` | DIVERGES | file is `progress/phaseStages.ts` |
| `stagePlans.ts` header says "the engine itself posts one stage (`samplingNormals`)" | DIVERGES | `phaseStages.ts:5-9` and `dentureCore.ts:163` show the engine now reports phases that are folded; the header is older |
| The build's first stage "Placing tips" is entered by the app before generate | IMPLEMENTED | `engine/dentureCore.ts:151` posts `DENTURE_STAGE.placing` |
| The scan's tilt fraction is posted by `orientAndScan` | IMPLEMENTED | `engine/dentureWorker.ts:50` |
| Denture build label key equals `'Building supports for {name}'` | IMPLEMENTED | `components/useSupportBuilds.ts:106`; the same label is used for every unit kind, so an aligner build row also gets the denture plan (its stage strings would not match, leaving time easing only) |
| `useStageState` is safe under StrictMode double-render | ASSUMED | ref mutation in render; `observe` is idempotent for the same row, so likely safe |
| Repair string `'Repairing the supports'` is posted only by `phaseStages` | IMPLEMENTED | `phaseStages.ts:26,33,37` |

## Open Questions
- `reset` is exported but this folder never calls it; used by tests only?
- The scan plan's `weight 15/85` and `typicalMs` are from "a large local scan"; dentures of other sizes ease at the wrong pace but stay monotonic.

## Verification
- Run: `npx vitest run src/denture/progress`
