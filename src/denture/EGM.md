# Denture job (`src/denture`)

## Overview
The denture workflow of the dental flow: start card words, Step 1 (print angle), Step 2 (supports), the denture settings, the parts list and the staged progress bar. It sits beside the aligner flow (`src/components`, `src/dental`) and reuses its shared pieces; every engine call goes through `engine/dentureClient.ts` to one denture Web Worker running the vendored geocore. The folder's entry for App is `useDentureJob`; the job kind of a profile id is decided in `jobKind.ts`; `kindText.ts` holds the one denture/retainer line for each aligner sentence. The legacy `README.md` here has a full module table; it was read and is not modified.

## Interface
- `useDentureJob(host: DentureJobHost)` -> `{active, client, orient, supports, rim}` (`useDentureJob.ts:29-36`); `active = isDentureJob(session.dentalProfile)`. The `DentureClient` is created lazily and disposed on unmount (`:30-32`).
- `jobKindOf(profileId)`, `isDentureJob`, `wordKindOf`, `tiltStepOf`, `DENTURE_PROFILE_ID` (`jobKind.ts:29,37,26,40,19`). `jobKindOf(undefined)` is `aligner`; an id neither family knows THROWS (`:30-32`).
- `kindText(key, kind)`, `kindMessage(message, kind)`, `retainerLine(key)`, `KIND_TEXT_KEYS`, `WordKind` (`kindText.ts:77,81,69,92,62`).
- Children: [check](./check/EGM.md), [engine](./engine/EGM.md), [parts](./parts/EGM.md), [progress](./progress/EGM.md), [settings](./settings/EGM.md), [state](./state/EGM.md), [steps](./steps/EGM.md) (with [orient](./steps/orient/EGM.md), [start](./steps/start/EGM.md), [supports](./steps/supports/EGM.md)).

## Invariants
- No silent fallback to the aligner pipeline: a given but unknown profile id throws naming it (`jobKind.ts:11-16,32`). Old projects with an unknown id are refused earlier, at load (`state/dentureState.ts:24`).
- `jobKindOf` chooses a pipeline; `wordKindOf` chooses only words (a retainer runs the aligner pipeline but speaks its own object name) (`jobKind.ts:22-27`). Never use `wordKindOf` to pick a pipeline.
- `kindText` is identity for the aligner and for a key with no denture line; the retainer line is a mechanical word swap (`kindText.ts:69-78`). Keys with a denture line are listed in `KIND_TEXT_KEYS` so the i18n test can check both sides are translated (`:92`).
- `retainerLine` must use template literals so `i18n.test.ts` does not collect the word parts as UI strings (`kindText.ts:71`).
- Exactly one client per job host: all three step hooks receive the same lazy `client` getter (`useDentureJob.ts:31-35`).
- The reducer's session, not this folder, owns "which step". The step hooks only read `session.dentalStage`/`dentalProfile`.

## Side Effects
- `useDentureJob` creates a Web Worker through `createDentureWorker` on first `client()` call and terminates it on unmount (`useDentureJob.ts:31-32`, `src/workers/factories.ts:16`).
- Module `jobKind.ts` evaluates `defaultProfileId('denture')` at import (`:19`).
- Everything else is in the children; see each contract.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/{host,editing}` (engine, profiles, edit session), `src/state/project` (`PrintScene`, `SceneCommand`, `PrintUnit`), `src/workers/factories`, `src/dentalTypes/typesReady`, `src/components/*` and `src/dental/*` (shared Step blocks, dial, rim tool), `src/i18n`.
- Used by: `src/App.tsx` (`useDentureJob`, `jobKind`, `kindText`, `PartsList`, `addOnTint`, `StagedProgress`, `startText`, `useAutoCheck`, `LiveTipSummary`, `caseFlip`); `src/components/{DentalBar,DentalSteps,StartScreen,OrientationBar,EditBar,ProblemList,problemText,DentalReviewBlocks,useDentalFlow,useSupportBuilds,useSupportChecks}`; `src/dental/{flow,dentalReducer,dentalCommands,rim/DentalRimStep,supports/DentalSupportsStep}`; `src/dentalTypes/typeRules`; `src/items/*`; `src/state/{project,sceneNormalize}`; `src/i18n.ts`; `src/kit/Catalogue.tsx`.
- Shared state / events: scene commands `denture/set`, `dentureRim/set`, `transform/set`, `supports/set`, `settings/set`, `unit/orientChosen`, `rim/set`, `rim/clear`, `batch`; session events `dentalLoading`, `dentureOriented`, `acceptDentalOrientation`, `dentalOrientFailed`, `dentalRimReopen`, `dentalRimDefined`; registry command `denture.resolveAll`; engine global slots (type graphs, drawn rim, flip) set per worker job.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Aligner flow stays in `src/components` and `src/dental`; shared pieces reused, not copied | INTENDED | `README.md:3-4`; imports in `steps/supports/DentureReviewPanel.tsx:6-19` reuse them |
| Lifting the denture flow out would be one line (the start card is one row of `components/purposes.ts`) | ASSUMED | README claim; `kindText`, `jobKind` and `stageAfterOrientation` are imported by ~25 files outside the folder (see Used by) |
| All engine calls go through `engine/dentureClient.ts` | DIVERGES (partly) | `steps/orient/useDentureRim.ts:87` calls wasm `withDentalMesh` on the main thread for rim projection; `check/ruleSpots.ts` calls `reviewDenture` but runs in the worker |
| Unknown profile id throws | IMPLEMENTED | `jobKind.ts:32` |
| `jobKind.ts` JSDoc for `jobKindOf` sits above `wordKindOf` | DIVERGES (cosmetic) | doc `jobKind.ts:21` precedes `wordKindOf` `:26`, `jobKindOf` at `:29` has the second doc block |
| README row `parts/addOnTint.tsx` | DIVERGES | file is `parts/addOnTint.ts` |
| README row `progress/phaseStages.ts` "fold engine phases" | IMPLEMENTED | `progress/phaseStages.ts:16` |
| `useDentureJob`'s `host.setStatus` has a third `other` argument that Step 1's host type omits | ASSUMED (compatible) | `useDentureJob.ts:25` vs `steps/orient/useDentureOrient.ts:50` |
| One dispatch per user action keeps Undo as one step | IMPLEMENTED | `batch` commands at the accept, turn, lattice and rim sites (children) |
| retainer jobs run the aligner pipeline | IMPLEMENTED | `jobKind.ts:26-27` (`wordKindOf` retainer, `jobKindOf` aligner by family) |

## Open Questions
- `stepOneText` and `fileStepText` treat retainer differently (the latter handles it, the former does not): is that intended?
- Should `jobKind.ts` import `WordKind` from `kindText.ts` while `kindText.ts` does not import `jobKind`? One-way today; keep it that way.
- Root has no test for `useDentureJob`'s lifecycle (client created once, disposed once).

## Verification
- Run: `npx vitest run src/denture` (full gate is in `CLAUDE.md`: `npm test` plus the walk)
