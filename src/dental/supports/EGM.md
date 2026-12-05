# Step 3, Supports (`src/dental/supports`)

## Overview

The aligner's Step 3 ("Supports"): `DentalSupportsStep.tsx` is the dock (verdict first, evidence behind Details, tools and
settings behind a folded Adjust, then the ways to finish) and `useSupportsStep.ts` is what its closing keys do (OK, Add
another, Export STL). The blocks inside the dock stay in `src/components/DentalReviewBlocks.tsx` / `ReviewSummary.tsx` because
the denture's supports step shares them. Back stays in `App.tsx` (it reaches every step's state). No legacy README here.

## Interface

- `DentalSupportsStep({ gesture, ui, review, ready, send, run, restore })` (`DentalSupportsStep.tsx:29`); re-exports `DentalReview`, `RimGap` types (`useSupportsStep.ts`/`DentalSupportsStep.tsx:18`).
- `useSupportsStep({ session, scene, dispatch, send, setStatus, requestView, setDoneHint, runExport })` -> `{ onSupportsCommand(id) }` (`useSupportsStep.ts:15,59`); `SupportsCommandId` = `dental.finish | dental.addAnother | dental.export` (`:63`).

## Invariants

- `onSupportsCommand` acts only when the session unit exists, stage is `review`, and the unit has `supports` (`useSupportsStep.ts:31`); otherwise silent no-op.
- Export marks the unit finished in the SESSION only (`exportedDental`, no scene command), then calls `runExport('active-printable')` (`:32-34`); arranging the plate is NOT done on finish (owner ruling 2026-11-18, comment `:37-43`).
- The ID label is normalised on OK/Add another: `settings/set` is dispatched only when `dentalLabelOf(labelText) !== labelText` (`:36,44-45`).
- The "stale" tone of the dock = `adjusting || verdictPending || (shown && !ready)` (`DentalSupportsStep.tsx:59`); a failed build (`ui.dentalBuildFailed`) outranks the previous verdict (`:61`).
- In Edit (`ui.dentalEditing`) the footer is `EditEnds` (Done / Discard changes) and Adjust opens by default; in Prepare it shows Add another + Back + the way on (`:87`, `:41`).
- Adjust open/closed is remembered per kind in `sessionStorage` under `'aligner'` (`adjustMemory.ts`, via `rememberAdjust('aligner', open)`, `DentalSupportsStep.tsx:73`).

## Side Effects

- Dispatches `batch` of `settings/set` (label) (`useSupportsStep.ts:44-45`); sends session events `exportedDental`, `addAnotherDental`, `finishDental` (`:33,49,53`).
- Calls `requestView('fit')`, `setDoneHint(count)`, `setStatus(...)` and `runExport(...)` (async, result not awaited).
- `rememberAdjust` writes browser `sessionStorage` (inside try/catch).

## Cross-Module Interactions

- Depends on: `@mixo-geocore/host/dental/label` (`dentalLabelOf`), `@mixo-geocore/host/supports/{export,unitSupports}`, `../adjustMemory`, `src/components/{DentalReviewBlocks,ReviewSummary,CommandButton,Panel,RestoreStepButton}`, `src/state/project` (scene commands).
- Used by: `src/components/DentalBar.tsx:13,158` (dock); `src/App.tsx:147,1279` (`useSupportsStep`, wired into `runCommand`).
- Shared state / events: session `dentalUnitId`, `dentalFinished`, `dentalStage`, `dentalEditing`; events `exportedDental`, `addAnotherDental`, `finishDental`; commands `dental.finish`, `dental.export`, `dental.addAnother`, `dental.back` (decided in [`../dentalCommands.ts`](../dentalCommands.ts); which of finish/export is visible depends on `flowEndsAtExport()` in `src/scenes/sceneMap.ts`).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Finishing one model does not move the others | IMPLEMENTED (no `arrangeCommands` call here) | `useSupportsStep.ts:37-45` |
| Export keeps the flow on Step 3 | IMPLEMENTED | `useSupportsStep.ts:32-34`; reducer `exportedDental` leaves stage (`../dentalReducer.ts:161-165`) |
| `dental.export` presses are refused unless `dentalReviewReady && !generating && !exporting` | IMPLEMENTED in the registry, not here | `../dentalCommands.ts:178` (this hook does not re-check readiness) |
| Back stays in App because it fails the "rule 1" hub test | INTENDED | `useSupportsStep.ts:10-13`, `docs/size-debt.md` |
| Both supports steps (aligner/denture) keep the same shape "by construction" | ASSUMED (shared blocks, but the two panels are separate files; no test compares them) | `DentalSupportsStep.tsx:22-24`, `src/denture/steps/supports/DentureReviewPanel.tsx` |
| Edit opens on its tools (Adjust open) | IMPLEMENTED | `DentalSupportsStep.tsx:41` |

## Open Questions

- `runExport` is fired with `void`; a rejection is reported only through whatever `runExport` does itself. Is that guaranteed for all failure paths?
- `onSupportsCommand` returns silently when `!unit.supports`. Can a Finish/Add-another key be pressed in that state (button enabled needs `dentalReviewReady`), so is the guard purely defensive?

## Verification

- Run: `npx vitest run src/dental` (no unit tests live in this folder); behaviour is walked by `npm run walk` (sections for Step 3, `x*`/`m12*`).
