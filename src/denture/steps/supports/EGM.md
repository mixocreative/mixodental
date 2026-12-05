# Denture Step 2: supports (`src/denture/steps/supports`)

## Overview
Step 2 of the denture job. `useDentureSupports` builds and exports a denture unit through the denture worker, resolves unresolved points from the model surface (one point or all), toggles lattice and the denture options, and stops a left unit's jobs. Pure modules decide the build job (`dentureBuildJob`), which points a click resolves (`resolvePoint`), when a scene change keeps the finished build (`rigidMove`), the status sentence (`reviewLineText`, `rebuildStatus`). `DentureReviewPanel` is the side panel, `ResolveSection` its Details block, `useAutoCheck` runs the support check once per build.

## Interface
- `useDentureSupports({client, dispatch, sceneRef, setStatus})` -> `{build, exportFiles, resolve, resolveAll, setLattice, setOptions, leave, resolvable}` (`useDentureSupports.ts:34,120`).
- `dentureJobOf(unit, mode, rules, revision?)` -> `DentureJob | undefined` (undefined without `unit.denture` or `unit.supports`) (`dentureBuildJob.ts:14-16`).
- `isResolvable`, `checksLandingFirst`, `resolveCommand(unit, ids)`, `resolvableIds(points)` (`resolvePoint.ts:17,23,26,35`).
- `PendingRebuild`, `awaitedBuild`, `pointFinish`, `landedFinish`, `allFinish`, `STILL_OPEN`, `REBUILD_STATUS_KEYS` (`rebuildStatus.ts:20,28,37,43,48,34,57`).
- `reviewLine(counts)` -> `ReviewLine` kinds `building|failed|fix|look|ready` (`reviewLineText.ts:35`).
- `isRigidPlateMove`, `keepsBuild`, `keptBuild` (`rigidMove.ts:28,48,78`).
- `DentureReviewPanel`, `DentureReviewInput` (`DentureReviewPanel.tsx:36,23`); `ResolveSection`, `unresolvedCounts` (`ResolveSection.tsx:13,29`); `useAutoCheck({build, checked, canRun, run})` (`useAutoCheck.ts:9`).

## Invariants
- A build is a pure function of the unit: same unit gives the same `DentureJob` (`dentureBuildJob.ts:9-13`); the job uses the generation frame/plate the supports were accepted at, not where the unit stands (`:20-21`).
- Resolving is one undoable scene command putting ids on `policy.modelLandingAllow`; ids already allowed are filtered and duplicates dropped; no new ids -> `undefined` (`resolvePoint.ts:26-31`).
- A tipless lowest point or bare island skips the edit-path landing check; any other point is checked (`reroute` via worker `checkLanding`) before it is allowed (`useDentureSupports.ts:76-87`).
- A refused island (lowest point faces sideways) is never resolvable (`resolvePoint.ts:17`).
- The finishing status sentence applies only to the build of the unit AFTER the allow, still the scene's current unit (`rebuildStatus.ts:28-29`, used at `useDentureSupports.ts:44`). The latest allow replaces an earlier pending one (`:67`).
- `keepsBuild` is false unless `before` has `denture` and `supports`, every key except `transform`, `settings`, `revisions` is the same object, the height is unchanged (tolerance 1e-9) and the turn is about the vertical (`rigidMove.ts:48-58`); `revisions` is skipped on purpose (`:38-42`). Settings may differ only in an ID label that builds the same (`:61-71`).
- `reviewLine` never says "ready" before the check ran on this build (`checked` defaults to true only for callers without a check) (`reviewLineText.ts:29-41`).
- Grey "accepted by rule" spots are not counted as findings (`DentureReviewPanel.tsx:54`).
- Each finished build is auto-checked at most once (`useAutoCheck.ts:14-15`).
- Details stays closed unless a real build exists; the verdict line stays dimmed during a rebuild (`DentureReviewPanel.tsx:56-65`).

## Side Effects
- Worker jobs: `client().build`, `checkLanding`, `exportFiles`, `cancel('build:<unit>:')`, `cancel('landing:<unit>:')` (`useDentureSupports.ts:42,83,54,116-117`).
- Dispatches `denture/set` (allow list, options, lattice), `settings/set` (`trussEnabled`), `batch` (`:68,102-104,110`).
- `setStatus` lines; `pending` ref mutated across renders (`:36`).
- `rememberAdjust('denture', open)` writes to session memory in `dental/adjustMemory` (`DentureReviewPanel.tsx:79`).
- Panel runs registry commands via `run(id)`: `denture.resolveAll`, `dental.addAnother`, `dental.back`, `reviewWayOn()` (`DentureReviewPanel.tsx:73,93,96,97`).

## Cross-Module Interactions
- Depends on: [engine](../../engine/EGM.md) (`DentureClient`, `DentureJob`, `DentureMesh`), [settings](../../settings/EGM.md) (`dentureRulesOf`, options, `DentureSettingsSection`), [state](../../state/EGM.md) (`engineDrawnRim`, `engineCaseFlip`), [parts](../../parts/EGM.md) (`PartsList`), `src/supports/unresolved/unresolvedText`, `src/state/rotation.turnsAboutVertical`, `src/components/DentalReviewBlocks`, `@mixo-geocore/host/supports/unitSupports`.
- Used by: `useDentureJob` ([root](../../EGM.md)); `App.tsx` (`useAutoCheck`); `components/useSupportBuilds.ts` (`keptBuild`/`rigidMove`); `components/DentalBar.tsx` (`DentureReviewPanel`); `dental/supports/DentalSupportsStep.tsx` and `kit/Catalogue.tsx` (`reviewLineText`).
- Shared state / events: scene commands `denture/set`, `settings/set`, `batch`; registry command `denture.resolveAll` (registered in [state](../../state/EGM.md)); `ui.dentureResolvable`, `ui.dentalBuildFailed`, `ui.dentalEditing`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A rigid move keeps the finished build and moves it | IMPLEMENTED | `rigidMove.ts:78-81`; proved on a real scan by `rigidMove.real.test.ts` (not re-run here) |
| Leaving Step 2 stops its builds and clears pending status | IMPLEMENTED | `useDentureSupports.ts:114-118` (requires App to call `leave`) |
| `leave` is actually called on Exit | ASSUMED | caller outside this folder (`App.tsx`) |
| `resolveAll` with nothing resolvable says so | IMPLEMENTED | `useDentureSupports.ts:94` |
| Export includes non-denture units through the generic runner | IMPLEMENTED | `useDentureSupports.ts:57` (`supportJobOf`) and `engine/dentureExport.ts:36` |
| Preview `build` uses `dentureRulesOf(unit)` with no profile override | IMPLEMENTED | `useDentureSupports.ts:40` |
| `useAutoCheck` is "once per finished build" | IMPLEMENTED | `useAutoCheck.ts:10-16` (identity of `build`) |
| `checkLanding` key is `landing:<unit>:<tip>`; `leave` cancels prefix `landing:<unit>:` | IMPLEMENTED | `engine/dentureClient.ts:121`, `useDentureSupports.ts:117` |
| README says `useDentureSupports` "builds and exports in the denture worker" | IMPLEMENTED | `useDentureSupports.ts:39-58` |
| `resolve` stale-guard: a landing result for a unit that has changed is still allowed on the unit "as it is now" | ASSUMED | `useDentureSupports.ts:86` re-reads the unit through `allow` |
| `dentureJobOf` omits `drawnRim` when the unit has none, and always passes `caseFlip` only when set | IMPLEMENTED | `dentureBuildJob.ts:28-29` |

## Open Questions
- `resolve` returns silently if `checkLanding` resolves `undefined` (replaced job): the "Looking for a landing" status line stays (`useDentureSupports.ts:82-84`).
- `rigidMove.keepsBuild` compares unit keys by identity; a new field added to `PrintUnit` that is rebuilt per command would silently disable keeping. Is there a guard test for the key list?
- `ResolveSection` and the panel both call `unresolvedCounts` (double compute); harmless.

## Verification
- Run: `npx vitest run src/denture/steps/supports`
