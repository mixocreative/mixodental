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

## Recipes - the five changes people make most

Agreed by Fable and Codex (2026-11-30) as the first thing a junior web designer needs: not only WHERE, but HOW. Each one
uses Step 2 (Support area) as the worked example; every other step works the same way.

**Before you start, see the app:** `npm run dev`, then open http://localhost:5173/mixodental/. The page reloads by itself
when you save a file.

1. **Change a word or a sentence.** Search the project for the English text. You find it twice or three times:
   - in the screen's file, inside `t('...')` - e.g. `t('Proposed support tips')` in `src/dental/area/DentalAreaStep.tsx`;
   - in `src/locales/ja.ts` and `src/locales/zh-Hant.ts`, as `'Proposed support tips': '...'`.

   Change the English in BOTH the screen file and the two locale files (the English is the key - if only one side
   changes, the translation silently disappears). Japanese uses the words in `src/glossary.ts`; Taiwan Chinese is
   written with `python ~/.config/gemini/gemini_chat.py`. A new kanji needs `npm run fonts`. `npm test` tells you if
   a translation is missing or uses a word the glossary rules out.
2. **Change a colour, size or spacing.** There are three stylesheets, loaded in this order (`src/main.tsx`):
   - `src/styles.css` - every element's rules, and the plain "paper" set of colours in its top `:root` block;
   - `src/items/items.css` - the file list's own rules, split out on 2026-11-30 as the first screen with its own
     stylesheet (loaded straight after `styles.css`, so the order the rules rely on is unchanged);
   - `src/styles/layout.css` - the layout of the 3D view only (its columns and rows, from the numbers at its top);
   - `src/styles/theme.css` - **the colours you actually see.** The app wears its "instrument" theme by default
     (`src/ui/theme.ts`), and that theme's colours are the block at the top of this file,
     `:root[data-theme='instrument'] { --ink: ...; }`. Change a colour HERE; changing it in `styles.css` only alters
     the paper theme underneath.

   Colours are NAMES (`--ink`, `--red`, `--paper`, `--line` ...): change a name's value, never type a raw `#hex` into a
   rule, or that one place stops matching the rest of the app. To find the rule for one element, right-click it in the
   browser, choose Inspect, and read its `class` and which file the rule came from - then search that file.
3. **Change what a button says, its hint, or why it is greyed out.** `src/dental/dentalCommands.ts` - search for the
   button's English label. Each button is one entry: `label`, `hint`, `visible`, `enabled`, `disabledReason`. Change
   the words there (and in the two locale files, recipe 1). An index at the top of its button list says which
   buttons belong to which screen. What the button DOES is NOT here - see the table below. The general editor
   buttons (Check, Add, Remove, Delete selection, Export of the plate) are not in this repo's own code: they come
   from `vendor/mixo-geocore/editing/commands.ts`, which is copied in from the engine repo and must never be edited
   by hand - ask an engineer to change their words in mixo-geocore.
4. **Move, add or remove a row in a panel.** Open the screen's file (the "Open first" column below). A panel is ordinary
   markup: each `<Panel>`, `<Field>` or `<p>` is one row, top to bottom in the order you see. Move the lines to move the
   row. Keep any `data-ui="..."` name as it is - the browser walk finds controls by it, and a renamed one fails it.
5. **Swap an icon.** Icons are SVG files in `src/ui/assets/icons/`, used as `<Icon name="tool-paint" />`. Replace the file
   with one of the same name, or add `tool-<name>.svg` for a new tool (Step 2's tool switch picks it up by name).
   `src/ui/assets/icons/README.md` says how they are drawn.

**Check before you hand it on:** `npm test` (2-3 minutes) catches missing words and broken rules; `npm run screens`
renders every step to PNG so you can compare; `npm run look` opens the screens for the eye. The full gate the repo
requires before a push is in `CLAUDE.md` (`npm run vendor:check`, `npm test`, `npm run screens`, `npm run build`,
`npm run walk`) - an engineer runs that one.

## The screens, in the order an operator meets them

| Screen | Open first | Also involved |
|---|---|---|
| **First screen** (drop files, choose what to make) | `src/components/StartScreen.tsx` | `startDrop.ts` (what a drop does) |
| **File list** (the cards, one per file) | `src/items/ItemsPage.tsx` (the page), `src/items/ItemRow.tsx` (one card) | its look: `src/items/items.css`; the Angle / Area / Supports marks: `stageMarks.ts` and where they open, `stageDoor.ts`; the gear's window: `src/recipes/SupportSettingsWindow.tsx`; `src/items/README.md` lists each file and each key |
| **Step 1 - Print angle** | `src/components/OrientationBar.tsx` | `useDentalFlow.ts` (what Next does), `src/dental/step1View.ts`, `orientationEvidence.ts`; a denture: `src/denture/steps/orient/` |
| **Rim** (an aligner's Step 1; "Edit rim" from Edit and on a denture) | `src/dental/rim/DentalRimStep.tsx` | everything in `src/dental/rim/` - its README names each file; the drawn line in 3D: `src/components/viewport/RimDraftLayer.tsx` and `viewport/babylon/rimDraw.ts` |
| **Step 2 - Support area** | `src/dental/area/DentalAreaStep.tsx` (the dock) | `src/dental/area/useAreaPainting.ts` (a paint stroke, the tool keys), `src/dental/manualArea.ts`, `areaRisk.ts`, `src/components/useAreaRisks.ts`, `useDentalPreview.ts`; the badge over the model is in `src/components/DentalBar.tsx` |
| **Step 3 - Supports** (and Edit) | `src/dental/supports/DentalSupportsStep.tsx` | `src/dental/supports/useSupportsStep.ts` (OK, Add another, Export STL), `src/components/DentalReviewBlocks.tsx` and `ReviewSummary.tsx` (shared with the denture), `EditEnds.tsx` (Done / Discard changes); a denture: `src/denture/steps/supports/` |
| **Any model** (the plain 3D editor) | the Transform panel in `src/App.tsx` (search `transform-lay-flat`) | Lay flat: `src/anyModel/` (its README); supports: the editor's Generate |
| **Export** | `src/components/useExport.ts` | `exportBatches.ts`, `exportOutcomeText.ts` |

## What is the same on every screen

- **A button's label, hint, shortcut, and when and why it is greyed out:** `src/dental/dentalCommands.ts` - one entry per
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
  - **More per-screen stylesheets, not taken:** the section once titled "Dental Step 3" turned out to style every
    dental dock and every titled widget, so it is shared and now says so ("Dental docks"); "Full-screen start" sits
    BEFORE shared sections, so moving it would change which rule wins wherever two target the same element. The file
    list was safe to move because it was the last screen section. Each further move is proved with
    `scripts/screens-shoot.mjs`: `npm run screens`, `shoot before/`, the move, `npm run screens`, `shoot after/`,
    `compare before/ after/` - byte-identical photographs of all 20 style-book pages, shown stable run to run.
  - **Next candidate, not taken:** `scripts/walk.mjs` (5,659 lines, one file) split per screen like the app's folders.
    Its sections already run on their own (`--only=`), and `EXPECTED_CHECKS` must stay one total, so the split is a
    file move with a shared check count - a job for a day when the walk can be watched, not an overnight run.
  - **Edit's Done / Discard changes and its detours** (`dental.editDone`, `dental.editDiscard`, `dental.edit.*`): they
    share the detour snapshot with Back and Next above; a module for them alone would be a hub.
- **Colours, sizes, spacing:** colours you see - `src/styles/theme.css` (top block); every element's rules -
  `src/styles.css` (its contents list is at the top of the file); the 3D view's layout - `src/styles/layout.css`.
- **Which screen is showing:** `src/App.tsx` (the `startScreen` and `session.dentalStage` values).

## Known rough edge, written down (code principle rule 8)

What one step does is spread over three places: its state and buttons in `src/dental/` (`dentalReducer.ts` and `dentalCommands.ts` since 2026-12-05), its button
handling in `App.tsx` (2,478 lines), and its work in a hook. Edit rim is the one step with a folder of its own
(`src/dental/rim/`), and it is the model the others should follow. A CANDIDATE cut, not a decided one: give each step
its folder and move its `runCommand` cases into that step's hook, as `useRimDrawing` took Edit rim's. Each move has to
pass the repo's test first - a module is clean when it hands back less than it is handed - and `docs/size-debt.md`
records what in `App.tsx` already failed that test and must stay (the `built` / `failedBuilds` maps).
