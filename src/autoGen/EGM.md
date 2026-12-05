# Auto-gen (`src/autoGen`)

## Overview

The deck's unattended generation: one aligner taken through Steps 1 to 3 without the step screens, so a case of many files
need not be walked one at a time. Three layers on purpose (owner's ruling 3, `docs/design.md#2026-11-18-card-deck-plan`):
`eligibility.ts` (pure: MAY this card go, and why not), `pipeline.ts` (no React: five engine calls, every decision taken by
`../dental/stages.ts`), and `useAutoGen.ts` (React: one-at-a-time queue, per-card state, Cancel). A finished card must be in
Step 3's own state so the editor cannot tell who got it there (ruling 2), so an auto-generated card opens at Step 3.
Legacy input read (not modified): [`README.md`](./README.md) (same folder in the repo).

## Interface

- `autoGenEligibility(card): { ready: true } | { ready: false; because: AutoGenBlock }` (`eligibility.ts:93`); `AutoGenBlock` = `unanswered | checking | needs-attention | no-rim | failed | full | built | own-area | in-progress | hand-angle` (`:29-78`). Input fields: `answered, detect, atCap, built, ownArea, inProgress, handAngle`.
- `failedRunAreaToUndo(run, same)` (`eligibility.ts:141`): whether a stopped run should take its own written area back off.
- `runAutoGen(unitId, profile, host: AutoGenHost, recipe?)` -> `AutoGenResult` = `{kind:'done', tips, angleMovedDeg?, angleCheck?: 'none-held'|'failed'|'not-scanned'} | {kind:'stopped', stop: AutoGenStop}` (`pipeline.ts:148,72`). `AutoGenStop` = `{at:'orient'|'area'|'supports'|'recipe', because}` (`:45-70`). `AutoGenHost` = `{ engine, scene(), commit(commands) -> PrintScene, live(unitId), step?(index) }` (`:114`). `AutoGenEngine = Pick<AnalysisClient, 'dentalOrient'|'dentalTiltScan'|'dentalRegion'|'dentalConfirmTilt'|'dentalPlace'>` (`:98`). `AUTOGEN_STEPS = 5` (`:131`).
- `useAutoGen({ analysis, dispatch, sceneRef, purposes, detected, atCap, resolveRecipe })` -> `{ cards, busy, eligible, start, startAll, cancel, cancelIfRunning, cancelCard, finished }` (`useAutoGen.ts:92,357-378`); `AutoGenCard` = `queued | running{step?} | done{tips,angleMovedDeg?,angleCheck?} | stopped{stop}` (`:41-69`).
- `autoGenSentence(card): Message | undefined` (`autoGenText.ts:18`): what a card says about its own run.
- `waitUntil(ready, tries, pause): Promise<boolean>` (`waitUntil.ts:9`).

## Invariants

- ONE pipeline at a time, always: `draining` claims the loop, `running` names the unit, `generation` invalidates in-flight runs (`useAutoGen.ts:117-120,146-151`). A cancel releases `running` but the stale drain still owns `draining`, so a new press queues behind it (`:325-328`, finally block `:249-259`).
- `live(unitId)` is asked after EVERY await in the pipeline and stops the run between steps when the generation moved or the unit left the plate (`pipeline.ts:163,183,195,234,264`; `useAutoGen.ts:208`).
- The pipeline's view of the scene is its own reduced copy (`working = reduceScene(working, batch)`, `useAutoGen.ts:191-201`), never `sceneRef.current`, which is one render behind a dispatch (`:175-190`).
- Every await in the pipeline has its own `.catch`, so a rejection stops at ITS step, not as a generic failure (`pipeline.ts:161-162,181-182,193-194,233,263`); a failed print-angle CHECK (`'failed'`) is told apart from "no angle held" (`'none-held'`) and from "no scan" (`'not-scanned'`) (`:213-243`).
- Turns happen before supports (a re-orient deletes supports): orient -> tilt scan -> area -> confirm -> accept -> place (`pipeline.ts:143-146`, steps 1-6). The confirm may turn once more (`:238-242`).
- Never generates over the operator's work: eligibility blocks `built`, `own-area`, `in-progress`, `hand-angle` BEFORE reading the detector (`eligibility.ts:110-113`) and the queue re-asks those facts at each card's turn (`useAutoGen.ts:160`); the cap is checked last (`eligibility.ts:127`).
- A missing recipe STOPS (`{at:'recipe', because:'missing'}`), never falls back to type defaults (`useAutoGen.ts:170-171`).
- No area found (`region.kind !== 'proposal'`) is a stop, not an empty policy (`pipeline.ts:202`).
- Zero tips writes nothing: `'no-tips'` stop before any support commit (`pipeline.ts:266`). `dentalLabelCommands` is dispatched AFTER the landing with the pre-landing unit (`:277`).
- A stopped (not cancelled-by-open) run takes back an area it wrote only when the card's area is still, by content, the one the run wrote and no supports landed (`failedRunAreaToUndo`; use at `useAutoGen.ts:222-238`).
- `running` is cleared only AFTER the card is written (`useAutoGen.ts:216-220,247`).
- The queue runs only for cards with a purpose (type) answered: `purposes.get(unitId)` undefined drops the card silently (`useAutoGen.ts:153-155`).

## Side Effects

- `useAutoGen` dispatches the pipeline's commits as `batch` scene commands (`:198-199`) and `dental/clear` when a failed run takes its area back (`:236`); keeps React state `cards` and refs `pending`, `running`, `draining`, `generation`, `undoOnCancel`.
- `waitUntil` use sets `window.setTimeout` timers (up to 20 x 25 ms) when a stopped run wrote an area (`useAutoGen.ts:230-232`).
- `runAutoGen` issues five worker jobs (`dentalOrient`, `dentalTiltScan`, `dentalRegion`, `dentalConfirmTilt`, `dentalPlace`), each with an activity key shown in the background-work list; commits scene commands through `host.commit` (turns + re-layout via `turnCommands`, accepted policy + presets, landed supports + label).
- Eligibility, text and `waitUntil` are pure.

## Cross-Module Interactions

- Depends on: `../dental/stages.ts` (`orientOutcome`, `tiltScanSettings`, `turnCommands`, `acceptedPolicy`, `alignerSettings`, `confirmOrder`, `settledPolicy`, `acceptCommands`, `dentalLabelCommands`), `../dental/flow.ts` (`keepsManualArea`, `opensAtArea`), `../items/detectState.ts` (`DetectState`, `detectStateOf`), `../state/project.ts` (`reduceScene`, scene types), `../state/history` (`sameData`), `../workers/analysisClient` (`AnalysisClient`), `../recipes/supportRecipe`, `@mixo-geocore/editing/landing` (`landPlacements`), `@mixo-geocore/host/{supports/unitSupports,dental/dentalTilt}`.
- Used by: `src/App.tsx` (`useAutoGen`; the deck wiring; opens a finished card at Step 3 via `openDentalSupports` carrying `angleCheck` notices, see [`../dental/EGM.md`](../dental/EGM.md)); `src/items/ItemRow.tsx` (`autoGenSentence`, `AUTOGEN_STEPS`, `AutoGenCard`), `src/items/ItemsPage.tsx`, `src/items/stageMarks.ts`; `scripts/perf/*` and the walk (sections `m12*`, `x0p`).
- Shared state / events: scene commands from the pipeline; the deck's `detected` map (read-only); `purposes` map; no session events (the session is not entered). Related: [`../anyModel/EGM.md`](../anyModel/EGM.md) (an Any model card is outside `purposesOf`, so this queue never sees it).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Parity with the editor by construction (one `stages.ts`) | IMPLEMENTED at the call level; equal outcome ASSUMED beyond counts (walk `x0p` compares counts not positions) | `pipeline.ts:6-9`; README parity section |
| README / header: "Six facts in" (README) and "Five facts in" (header) | DIVERGES (the function takes seven fields: `answered, detect, atCap, built, ownArea, inProgress, handAngle`) | `eligibility.ts:23-25` vs `:93-102` |
| `AutoGenCard` stopped: "with the unit untouched" | DIVERGES (the pipeline commits as it goes, the file's own header says so) | `useAutoGen.ts:68` vs `:33-38` |
| `needs-attention`/`no-rim` stops say nothing on the card (detect chip owns the words) | DIVERGES (code now DOES say a sentence for them; comment above `autoGenSentence` says they say nothing) | `autoGenText.ts:14-17` vs `:58-59` |
| Hook `useAutoGen` has no unit test | IMPLEMENTED (only walk `m12`, `m12b`); README says it is a decision | README "Where each layer is tested" |
| README lists tests `eligibility.test.ts`, `pipeline.real.test.ts` only | DIVERGES (also `pipeline.test.ts`, `autoGenText.test.ts`, `waitUntil.test.ts` exist) | folder listing |
| Cancel from the card undoes the written area; open-the-card does not | IMPLEMENTED | `cancelCard` `useAutoGen.ts:338-341`, `cancelIfRunning` `:319-331`, `undoOnCancel` `:126,234` |
| Undo of a stopped run's turns is reachable from the deck | DIVERGES from an older claim; README says it is NOT reachable (written down) | README "What Stop costs" |
| `{at:'orient', because:'gone'}` means the unit left during orient | DIVERGES (the same stop is returned after later awaits too) | `pipeline.ts:195,234,264` |
| Unknown stop `at`/`because` combos are exhaustive in `autoGenSentence` | ASSUMED (`default` returns `undefined`, `gone` only) | `autoGenText.ts:61` |
| Placement writes nothing when it fails | IMPLEMENTED for `no-tips`; `again.length > 0 || landed.length === 0` also stops before commit | `pipeline.ts:266-270` |
| A card stays finished after a reload | IMPLEMENTED differently: "finished" is the unit's own `supports`, not `cards` | `useAutoGen.ts:274-284` |

## Open Questions

- `pipeline.ts` calls `detectStateOf(answer)` on the fresh orient answer; a doubt that appears only now stops the run AFTER nothing is committed yet, but the deck chip stays "Ready" (the card says so in words). Is a deck-wide refresh of that chip intended?
- The queue holds one `profile` per card read at the card's turn; the recipe is resolved at the same time. Can `purposes` change between `resolveRecipe` and `runAutoGen` start (same tick, so apparently not)?
- The `cancel()` function removes running cards from `cards` but leaves `undoOnCancel` entries untouched; are they cleaned up if the stale run never reaches `delete` (`:234`)?
- Memory: one run at a time is justified by OOM risk and the deck budget; is `atCap` re-checked per queued card or only when pressed (it is only in `eligible`, called by `start`)?

## Verification

- Run: `npx vitest run src/autoGen` (`pipeline.real.test.ts` skips without `samples/`); behaviour of `useAutoGen` only through `npm run walk` (checks `m12`, `m12b`, `x0p`).
