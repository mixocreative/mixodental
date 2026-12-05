# The deck: file cards (`src/items`)

## Overview
The Items page ("the deck"): one card per dropped model, plus a card per refused file, the batch orientation check that runs behind them, the row pictures, and the case-level budget/tally lines. Layout is `ItemsPage.tsx`; what a card says is decided by small pure modules (`rowState`, `detectState`, `stageMarks`, `stageDoor`, `rowPurpose`, ...) that return states or `Message`s, never strings, so the UI re-translates. Two hooks own the async work: `useBatchDetect` (orient each file, one at a time) and `useThumbnails` (draw one picture per task). Intent lives in the legacy `./README.md` (not modified) and `docs/design.md#2026-11-07-import-and-items-flow`. State is NOT kept here: `App.tsx` owns `units`, `unitPurposes`, `refusedFiles` and passes them down (`App.tsx:2315` renders `<ItemsPage …>`). The case summary line comes from [../deck/EGM.md](../deck/EGM.md).

## Interface
Pure decision modules (no React):
- `rowState.ts`: `ImportRefusal` (:43), `RowState` (:53), `ROW_STATES` (:65), `verdictOfRefusal` (:69), `verdictOfDiagnosis` (:80), `verdictOfRepair` (:91), `offersRepair` (:100). Nine states in three partitions; only five reachable this release.
- `rowText.ts`: `rowSentence(row): Message | undefined` (:36), `rowIsReachable` (:72) — text only for the five reachable states; a `never` makes a new state a compile error.
- `detectState.ts`: `OrientDoubt` (:27), `DetectState` (:39: waiting | running | oriented{turned,cleaned?} | check{doubts} | no-rim | failed{because?:'timeout'}), `refusedAsUnsound` (:104), `detectStateOf(result)` (:108), `detectSentence(state, kind)` (:153).
- `stageMarks.ts`: `STAGES` (:33, = `ALIGNER_STEPS` from `src/dental/stepCount`), `CardFacts` (:45), `stageMarks(card)` (:69), `awaitsFirstPress` (:141).
- `stageDoor.ts`: `stageDoor(stage, {built, areaHeld, noRim}): StageDoor` — where a mark opens; on a built card the Angle/Area/Rim marks go through Edit's own confirm commands (`dental.edit.angle|area`, `dental.rim.enter`). A door's `then` is a `DoorPress` (`command`, `at`, optional `next`), so one door can chain two presses: the Rim mark on a card with Step 2 work is Step 2, its Back, then Edit rim (UX sweep D6). App clears a waiting door on every open (`startItem`, D5).
- `rowPurpose.ts`: `purposeOfUnit` (:23), `holdsTypedWork` (:36), `profileToOpen` (:45), `purposesOf` (:50) — a unit's own built type beats the operator's pending answer.
- `deckBudget.ts`: `RESIDENT_BYTES_PER_TRIANGLE = 18` (:39), `CASE_BUDGET_BYTES = 2 GiB` (:52, "chosen, not measured"), `PRACTICAL_MAX_MODELS = 200` (:65), `deckUsage(triangles, allowance)` (:88), `formatBytes` (:124).
- `nextItem.ts`: `itemsLeft` (:34); `nextItem` left with the Start key, 2026-12-05. `dropGrain.ts`: `dropKeepsOneFile` (:23), `filesToImport` (:26). `refusalOf.ts`: `refusalOf(error): ImportRefusal` (:21). `itemSummary.ts`: `sizeSummary` (:21), `triangleSummary` (:31).
- `thumbnail.ts`: `Thumbnail`, `ThumbCache` (:49), `THUMB_SIZE = 208` (:71), `THUMB_FOV = 40` (:79), `nextThumbnailToDraw` (:112), `prunedThumbnails` (:125), `thumbFraming` (:147). `orbit.ts`: `NO_TURN`, `turnedBy` (:51), `orbitPosition` (:62), `RADIANS_PER_PIXEL` (:40).

React:
- `ItemsPage({ units, refused, detected, thumbnails, finished, purposes, onPurpose, onStart, onRemove, onFiles, onUnsupported, onBack, onExport, onRetry, autoGen…, recipes, anyRuns…, … })` — `ItemsPage.tsx:42` (~40 props, all callbacks/data from App).
- `ItemRow` (`ItemRow.tsx:45`), `RefusedRow` (`RefusedRow.tsx:19`), `CardShot` (`CardShot.tsx:36`: cached still + live canvas, 150 ms dwell), `CardEnlarge` (`CardEnlarge.tsx:28`).
- `useBatchDetect({ units, purposes, analysis, unitName, onCleaned }) → { states, retry }` (`useBatchDetect.ts:38`); `useThumbnails(units, enabled, supportMeshes) → ThumbCache` (`useThumbnails.ts:22`).
- `items.css` — the deck's styles, imported by `src/main.tsx:13` and `src/kit/main.tsx`.

## Invariants
- Rows and refused rows use `data-ui` names keyed to the unit id, never the index (`ItemsPage.tsx` header comment; table in `docs/ui-styling.md`).
- Detection is strictly sequential and per file: one `dentalOrient` at a time off a ref queue (`useBatchDetect.ts:83,117-118`), each under that row's own profile (`purposes.get(unit.id)` captured at queue time, :106).
- A unit is detected only when it has an answer AND it is not a denture job (`useBatchDetect.ts:102-103`); denture orienting belongs to its own step (`src/denture/steps/orient`).
- `started` only grows; `retry(id)` is the sole way to forget an id, and it also deletes the row's old verdict and bumps `retries` so the effect reruns (`useBatchDetect.ts:172`).
- One orient is capped at 2 min (`ORIENT_TIMEOUT_MS`, :21); a timeout is recorded as `failed{because:'timeout'}` (:136).
- The only repair that runs: an aligner refused as an unsound mesh gets one `dropCollapsed`, kept only if it then orients and `onCleaned` accepts (`useBatchDetect.ts:145-153`; `refusedAsUnsound` `detectState.ts:104`).
- Only one card may be live (hold the deck's single renderer) and never together with the enlarged card: `liveId`/`enlargedId` in `ItemsPage.tsx:251,260`; `enlarge` clears `liveId`.
- The page takes keyboard focus on mount; Escape calls `onBack` (`ItemsPage.tsx:274-277`), so the workspace's own Escape handler must stay disabled while a start screen is up (`App.tsx` keydown effect, `if (startScreen !== null) return;`).
- Every drop onto the page ADDS files (never the Step-1 keep-one rule) and unsupported files are reported via `onUnsupported`, not dropped silently (`ItemsPage.tsx:278-285`); `isModelFile` is `.stl` only (`components/startDrop.ts:45`).
- A summary line must agree with the rows: `jobSentence(jobTally(units, refused))` (`ItemsPage.tsx:195`) uses the same `verdictOf*` functions.
- Deck pictures are cached by `unit.source` identity but drawn from the display mesh (`useThumbnails.ts` comment); cache is dropped on GL context reset (`onRigReset`).
- No colour/thumbnail GL code in this folder: `drawThumbnail`/`deckRig`/`liveCardView` live in `src/components/viewport/` (`threeBoundary.test.ts` keeps three.js in the view layer).

## Side Effects
- `useBatchDetect`: calls `AnalysisClient.dentalOrient` / `dropCollapsed` (worker jobs `batch-orient:<id>`, `batch-clean:<id>`); calls `onCleaned`, which in App writes a `unit/restore` history step with a fresh diagnosis; keeps `started`, `queue`, `running` refs and a `states` Map in React state.
- `useThumbnails`: `window.setTimeout` per drawn picture; calls `drawThumbnail` (shared WebGL context); subscribes to `onRigReset`.
- `ItemsPage`: `root.current?.focus()` on mount; drop/dragover handlers call `preventDefault`.
- `CardShot`/`CardEnlarge`: canvases and pointer drags (turn via `orbit.ts`), dwell timers.
- No storage, network or global writes.

## Cross-Module Interactions
- Depends on: `../state/project` (`PrintUnit`), `../state/diagnosis` (`ImportDiagnosis`), `../workers/analysisClient` + `../workers/jobErrors`, `../autoGen/*` (card auto-gen state/text), `../recipes/*` (support settings window), `../denture/jobKind` + `kindText`, `../dental/stepCount`, `../components/{PurposeSelect,purposes,startDrop,hint}`, `../components/viewport/{drawThumbnail,deckRig,liveCardView}`, `../anyModel/layFlat`, `../i18n` (`Message`), `../ui/{Icon,ScreenHeading}`, `../dentalTypes/typesReady` (`refusedTypes`), `../deck/jobSummary`, `@mixo-geocore/host/{core/budget,core/analysis,dental/*,supports/unitSupports}`.
- Used by: `App.tsx` (imports `ItemsPage`, `useThumbnails`, `useBatchDetect`, `deckUsage`, `holdsTypedWork/profileToOpen/purposeOfUnit/purposesOf`, `stageDoor`, `Stage`, `ImportRefusal`: `App.tsx:123-137,2315`); `components/useImportFiles.ts` (`dropKeepsOneFile`, `filesToImport`, `refusalOf`, `ImportRefusal`); `components/viewport/*` (`THUMB_FOV/THUMB_SIZE`, `orbit`, `thumbFraming`); `src/autoGen/{eligibility,pipeline,useAutoGen}.ts`, `src/state/diagnosis.ts` and `src/deck/jobSummary.ts` (types/verdict functions).
- Shared state / events: reads App reducer data only through props. Writes via callbacks: `onPurpose` (App `unitPurposes` map, re-detect via `retryDetect`), `onStart`/`onStage` (App opens the dental flow; `stageDoor` result is executed in App), `onFiles` (import), `onRemove`, `onExport`/`onExportCard`, `onAutoGen*`, `onLabel`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| "`ItemsPage` holds NO state" | DIVERGES | header `ItemsPage.tsx:34` vs three `useState` hooks (`liveId` :251, `enlargedId` :260, `settingsId` :264); README softens it to "no state about a card" |
| Detection runs strictly one row at a time so "running" is true when shown | IMPLEMENTED | `useBatchDetect.ts:117-118` awaits inside a `while (queue.length)` loop |
| Denture rows never enter the batch | IMPLEMENTED | `useBatchDetect.ts:102-103` (`!isDentureJob`) |
| Only five of nine row states are reachable; repair states have no text | IMPLEMENTED | `rowText.ts:36` + `rowIsReachable`; `jobSummary.ts:73` lists only `holes`/`malformed` |
| Repair press is cut, but one auto repair exists (drop collapsed triangles on refusal) | IMPLEMENTED | `useBatchDetect.ts:145-153`; README "round 33" |
| README: "`useBatchDetect` … under the case's answer or that row's own override" | DIVERGES | README table row vs `useBatchDetect.ts:38-50` (per-file `purposes` only; no case-wide answer) |
| Each row verdict equals what the tally counts | IMPLEMENTED | `jobSummary.ts:75-96` calls `verdictOfDiagnosis`/`verdictOfRefusal` |
| A queued unit that is removed before its turn is skipped | ASSUMED | the queue (`:83`) holds `{unit, profile}` objects; no liveness check before `dentalOrient` (:128) |
| An exception thrown synchronously by `analysis()`/`dentalOrient` cannot strand `running.current = true` | ASSUMED | only promise rejection is caught (`.catch` :134); `running.current = false` is set after the loop (:157) with no `finally` |
| CASE_BUDGET_BYTES = 2 GiB is a sound allowance | ASSUMED | `deckBudget.ts:42-52` says "chosen, not measured" |
| The deck imports STL only | INTENDED | `isModelFile` is `.stl` only (`startDrop.ts:45`) while the bench import copy says "STL, GLB or glTF" (`src/locales/ja.ts` key); not reconciled in docs read here |
| `useThumbnails` never draws for a list nobody sees | IMPLEMENTED | `enabled` gate, `useThumbnails.ts` (`if (!enabled) return;`); App passes `startScreen === 'items'` (`App.tsx:671`) |

## Open Questions
- Queue vs removal: if a row is deleted while queued/running, does its `dentalOrient` still run and write a stale entry into `states` (never pruned)? `states` is a grow-only Map keyed by unit id.
- `useBatchDetect.onCleaned` returns false when the unit changed; the row then "keeps its refusal" — is the discarded cleaned mesh and its `diagnosis` ever recomputed?
- `ItemsPage` takes ~40 props: is it a layout or a hub? The legacy README claims layout-only, the prop list says otherwise.
- `items.css` is imported from `main.tsx` right after `styles.css` for cascade order (`main.tsx:12`); is that order tested?

## Verification
- Run: `npx vitest run src/items`
- Pure-chain check: `npx vitest run src/items/verdictPipeline.test.ts`
