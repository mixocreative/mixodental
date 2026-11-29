# Where each screen lives

A map for a person who wants to change something on one screen and does not know where to start. The app is ONE page
that swaps screens, not a website of separate pages, so a screen is a set of files rather than one file. For each
screen: what you see, the file to open first, and the others it uses.

Written 2026-11-30. If a file named here has moved, search for the words on the screen (below) and fix this page.

## Find anything in two moves

1. **Search for the words.** Copy the English text of a button or message and search the whole project (VS Code:
   Ctrl+Shift+F). You land on the file that shows it, and on its Japanese and Chinese lines in `src/locales/ja.ts` and
   `src/locales/zh-Hant.ts` - change all three when you change a wording.
2. **Search for its name.** Almost every element carries a fixed name, `data-ui="..."`. In the browser, right-click it,
   choose Inspect, read the name, and search the project for it.

## The screens, in the order an operator meets them

| Screen | Open first | Also involved |
|---|---|---|
| **First screen** (drop files, choose what to make) | `src/components/StartScreen.tsx` | `startDrop.ts` (what a drop does) |
| **File list** (the cards, one per file) | `src/items/ItemsPage.tsx` | `src/items/` (its README lists each file), `src/deck/` |
| **Step 1 - Print angle** | `src/components/OrientationBar.tsx` | `useDentalFlow.ts` (what Next does), `src/dental/step1View.ts`, `orientationEvidence.ts`; a denture: `src/denture/steps/orient/` |
| **Edit rim** (inside Step 1, or from Edit) | `src/dental/rim/DentalRimStep.tsx` | everything in `src/dental/rim/` - its README names each file; the drawn line in 3D: `src/components/viewport/RimDraftLayer.tsx` and `viewport/babylon/rimDraw.ts` |
| **Step 2 - Support area** | `src/dental/area/DentalAreaStep.tsx` (the dock) | `src/dental/area/useAreaPainting.ts` (a paint stroke, the tool keys), `src/dental/manualArea.ts`, `areaRisk.ts`, `src/components/useAreaRisks.ts`, `useDentalPreview.ts`; the badge over the model is in `src/components/DentalBar.tsx` |
| **Step 3 - Supports** (and Edit) | `src/dental/supports/DentalSupportsStep.tsx` | `src/dental/supports/useSupportsStep.ts` (OK, Add another, Export STL), `src/components/DentalReviewBlocks.tsx` and `ReviewSummary.tsx` (shared with the denture), `EditEnds.tsx` (Done / Discard changes); a denture: `src/denture/steps/supports/` |
| **Export** | `src/components/useExport.ts` | `exportBatches.ts`, `exportOutcomeText.ts` |

## What is the same on every screen

- **A button's label, hint, shortcut, and when and why it is greyed out:** `src/dental/editingMode.ts` - one entry per
  button (search its label). Both 3D views and every panel read these, so a button is changed in one place.
- **What a button DOES when pressed:** the `runCommand` switch in `src/App.tsx` - search for the button's id, for
  example `'dental.rim.snap'`. Most steps hand the work to their own hook, in their own folder:

  | Step | Its keys are pressed in |
  |---|---|
  | Step 1 - Print angle | `src/components/useDentalFlow.ts` (Use detected, Next) |
  | Edit rim | `src/dental/rim/useRimDrawing.ts` `onRimCommand` (Snap rim, Close loop, Delete point, Clear, Done) |
  | Step 2 - Support area | `src/dental/area/useAreaPainting.ts` `onAreaCommand` (the four tools; a paint stroke too) |
  | Step 3 - Supports | `src/dental/supports/useSupportsStep.ts` `onSupportsCommand` (OK, Add another, Export STL) |

  **What stays in `App.tsx`, measured (2026-11-30), with the reason** - each was checked against the repo's rule 1 (a
  module must hand back less than it is handed) and failed it, so moving it would make the code harder to follow:
  - **Back** (`dental.back`): it reaches every step's state - Edit's detour snapshot, Step 1's detection, the deck -
    about a dozen App values for one handler.
  - **Step 2's Next / Edit's Done** (`dental.generate`): the area preview, the build, the label and Edit's detour
    snapshot - about ten App values.
  - **Edit rim's way in, Draw by hand, Detect again**: they reach the worker and the step flow.
  - **A denture's side flip** (`dental.denture.flipFront` / `flipTeeth`): already three lines on the pure
    `denture/state/caseFlip.ts`; `useDentureRim` (which rescans after a flip) has one job, the drawn rim, and taking
    the key in would blur it for no gain.
  - **Next candidate, not taken:** `scripts/walk.mjs` (5,659 lines, one file) split per screen like the app's folders.
    Its sections already run on their own (`--only=`), and `EXPECTED_CHECKS` must stay one total, so the split is a
    file move with a shared check count - a job for a day when the walk can be watched, not an overnight run.
  - **Edit's Done / Discard changes and its detours** (`dental.editDone`, `dental.editDiscard`, `dental.edit.*`): they
    share the detour snapshot with Back and Next above; a module for them alone would be a hub.
- **Colours, sizes, spacing:** `src/styles.css`.
- **Which screen is showing:** `src/App.tsx` (the `startScreen` and `session.dentalStage` values).

## Known rough edge, written down (code principle rule 8)

What one step does is spread over three places: its state and buttons in `editingMode.ts` (979 lines), its button
handling in `App.tsx` (2,478 lines), and its work in a hook. Edit rim is the one step with a folder of its own
(`src/dental/rim/`), and it is the model the others should follow. A CANDIDATE cut, not a decided one: give each step
its folder and move its `runCommand` cases into that step's hook, as `useRimDrawing` took Edit rim's. Each move has to
pass the repo's test first - a module is clean when it hands back less than it is handed - and `docs/size-debt.md`
records what in `App.tsx` already failed that test and must stay (the `built` / `failedBuilds` maps).
