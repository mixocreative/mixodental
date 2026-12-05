# Denture Step 1: print angle (`src/denture/steps/orient`)

## Overview
Step 1 of the denture job. After a file is dropped, `useDentureOrient` has the denture worker stand the model upright and scan print angles, turns the unit to the pick, keeps a live-tilt handle open so each dial position colours the tips by path state, and on Next places the accepted pose's tips and writes one undo batch. `useDentureRim` is the denture's half of the shared "Edit rim" tool. The rest are small pure helpers (scan ending, dial sync, tip layers, accept commands, words). The legacy `src/denture/README.md` describes the same files; it was read and not modified.

## Interface
- `useDentureOrient(host)` -> `{ start, useDetected, next, invalidate, tilt, chooseTilt, markHand, proposed, tipLayers, counts, sides }` (`useDentureOrient.ts:57`, return at `:263`). `host` is `DentureOrientHost` (`:39`): `client`, `dispatch`, `send`, `sceneRef`, `sessionRef`, `session`, `freeTransform`, `rotation`, `setStatus`, `requestView`.
- `useDentureRim(host)` -> `{ enter, done, detectAgain }` (`useDentureRim.ts:24,113`); `rescan` is `useDentureOrient.start`.
- `scanOutcome(unitId, settled)` -> `ScanOutcome` `ready | failed` (`scanOutcome.ts:22`); types `ScanSettled`, `ScanOutcome`.
- `acceptCommands(unit, AcceptedPose)` -> `SceneCommand[]` `[settings/set, transform/set, supports/set, denture/set]` (`acceptCommands.ts:20`).
- `dialFollowsPose(tilt, rotation)` -> same `Ready` object when already in sync (`dialSync.ts:19`).
- `liveTipLayers(paths, colours, radiusMm=0.45)`, `tipCounts(paths)`, type `TipColours` (`liveTipLayers.ts:28,14,11`); `tipColours()` reads CSS tokens (`tipColours.ts:10`).
- `LiveTipSummary({counts})` legend (`LiveTipSummary.tsx:9`); `stepOneText(profileId, lang)` -> `{title, profileName, ready, waiting}` (`stepOneText.ts:19`).

## Invariants
- A newer scan, Next, or leaving the step invalidates all older async answers: `seq` ref bumped in `start` (`useDentureOrient.ts:102`), `next` (`:199`), `invalidate` (`:230`); `start` also checks `stale()` (`:111`) which includes `activeUnitId !== unit.id`.
- Every scan ending leaves the `scanning` state (`scanOutcome.ts:22-30`; used at `useDentureOrient.ts:129`). A `scanning` tilt is cleared by `invalidate` (`:235`).
- Only one live handle exists: `closeLive` disposes the throttle and calls `liveClose` (`:72-79`); called by `start`, `next`, `invalidate`, step-leave effect (`:241`), unmount (`:244`).
- Live tips are shown only when `inStep && !freeTransform && live.tiltDeg === the dial row's tiltDeg` (`:256`). Tips and counts are therefore never from another tilt.
- Side names are shown only for the unit whose scan is `ready` (`:262`); a new `start` clears them (`:110`).
- A hand-chosen angle (`unit.orientChosen === 'hand'`) is kept on reopen: dial opens on its row and the model is not turned (`:139-150`).
- A change of the drawn rim OR the case flip, for the same unit, in `ready` Step 1, rescans (`useDentureRim.ts:102-111`). A unit change alone does not (`before.unitId !== unitId` returns).
- `liveTipLayers` iterates `path, fallback, none, unknown` so an unrecognised tip state still renders (`liveTipLayers.ts:22`).
- `dialFollowsPose` returns the same object when nothing changes, so the sync effect can skip a re-render (`dialSync.ts:20`, `useDentureOrient.ts:251`).
- `acceptCommands` copies position/rotation so the stored frame never aliases the live transform (`acceptCommands.ts:21`).
- Free transform confirmed: `markHand` marks the tilt `hand` and dispatches `unit/orientChosen` (`useDentureOrient.ts:186-191`).

## Side Effects
- Worker jobs through `DentureClient`: `orient`, `liveOpen`, `liveAt` (via throttle), `liveClose`, `place`, `cancel('orient:')`, `cancel('place:')` (`useDentureOrient.ts:106-107,123,158,78,208,233-234`); `detectedRim` (`useDentureRim.ts:39`).
- Dispatches `batch[transform/set + arrangeCaseCommands + unit/orientChosen]` on every turn (`:88-91`), `acceptCommands` batch on Next (`:214`), `rim/set`, `rim/clear`, `dentureRim/set` (`useDentureRim.ts:52,55,60,78,90-91`).
- Session events `dentalLoading`, `dentalOrientFailed`, `dentureOriented`, `acceptDentalOrientation`, `dentalRimReopen`, `dentalRimDefined` via `send`.
- `requestView('fit')` after scan (`:151`) and with the Step 2 inset after Next (`:218`).
- `setStatus` writes status lines; `withDentalMesh` runs a wasm session on the main thread for rim projection (`useDentureRim.ts:87`).
- Reads CSS tokens at render of tip layers (`tipColours.ts:11`).

## Cross-Module Interactions
- Depends on: [engine](../../engine/EGM.md) - `DentureClient`, `liftedFrame`, `scanSettingsOf`, `liveTiltThrottle`.
- Depends on: [settings](../../settings/EGM.md) - `dentureSupportSettings`, `dentureRulesOf`, `startingOptionsOf`.
- Depends on: [state](../../state/EGM.md) - `engineDrawnRim`, `engineCaseFlip`.
- Depends on: `src/dental/*` (`flow.rowOfPose`, `stepPanelInset`, `sideAnchors`, `rim/*`, `orientationEvidence`), `src/components/useDentalFlow` (type `DentalTiltState`), `src/components/appShared.isAbort`, `src/core/surfacePath/*`, `@mixo-geocore/*`.
- Used by: `useDentureJob` ([root](../../EGM.md)); `App.tsx` uses `LiveTipSummary`; `components/DentalBar.tsx` uses `stepOneText`.
- Shared state / events: reducer commands listed above; engine slots are set per job by the worker, never here; `unit.orientChosen`, `unit.dentureRim`, `unit.dentureFlip`, `unit.rimDraft` are read from `sceneRef`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Stale async results never apply | IMPLEMENTED | `useDentureOrient.ts:111,127,210,223` |
| Unmount or leaving Step 1 frees the worker handle | IMPLEMENTED | `useDentureOrient.ts:241-244` |
| Every scan ending leaves "scanning" | IMPLEMENTED | `scanOutcome.ts:22`, `useDentureOrient.ts:129-135` |
| A drawn rim that cannot be laid is reported | IMPLEMENTED | `useDentureOrient.ts:221` (reads `placed.rim.problem`) |
| `start` cancels only `orient:` and `place:`; a pending `live-open` from the old scan is not cancelled, but `closeLive` frees the old handle first | ASSUMED | `useDentureOrient.ts:104-107` |
| Retainer jobs get aligner words in `stepOneText` (only denture vs not) | DIVERGES | `stepOneText.ts:20` vs `kindText.ts:62` which defines a retainer word kind |
| `useDentureOrient` host `setStatus` takes 2 args; `useDentureJob` passes a 3-arg one | ASSUMED (compatible) | `useDentureOrient.ts:50`, `useDentureJob.ts:25` |
| Scan total counts tilts as `(range - start)/step + 1`, matching Rust `scan_tilts` | INTENDED | comment `useDentureOrient.ts:118-119` |
| Stale-check inside the live tilt `then` also ignores a handle from a replaced scan | IMPLEMENTED | `useDentureOrient.ts:159` (`throttle.current?.throttle === handle`) |
| `turnTo` lists `sessionRef` in deps but never reads it | ASSUMED (harmless) | `useDentureOrient.ts:83-92` |

## Open Questions
- Should `start` also `cancel('live-open:')`? A queued open for a replaced scan still runs on the single worker.
- `liveTipLayers` names layers `Live tips: <state>` (English, untranslated); is it user-visible?
- `useDentureRim.enter` reads `dentalUnitId` at call time; if the unit changes while detection runs only the stage/unit guard protects it.

## Verification
- Run: `npx vitest run src/denture/steps/orient`
