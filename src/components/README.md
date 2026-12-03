# src/components: the view layer, and what `App.tsx` hands to it

This folder is the view layer. `threeBoundary.test.ts` draws the line here: **three.js is allowed in
`src/components/` and almost nowhere else**, so the rules and the core can be ported to another
renderer. Everything outside this folder that touches three.js is a listed exception with a reason.

Two kinds of file live here, and the distinction is worth keeping straight:

- **Components** (`*.tsx`) — the panels, bars, screens and viewport. They render and report presses.
- **Hooks** (`use*.ts`) — one job of the app each, lifted out of `App.tsx`. They hold state, talk to
  the workers, and write the status line. They render nothing.

## Adding a category, or a type

**A category** (aligner, retainer, denture: what the operator answers to "What are you making?") is code. It
runs on an engine pipeline (`DentalKind`: aligner or denture), and **a category is not always a pipeline of its
own**: the retainer is the app's category on the aligner pipeline, because it prints as the same thin shell (owner,
2026-11-28). To add one, in this order:

1. **The pipeline.** If an existing one prints it, skip this step. Otherwise the engine (`mixo-geocore`) needs the
   new kind in `DentalKind` / `DENTAL_KINDS` (`host/dental/dentalKind.ts`), its profile family and its pipeline,
   vendored with `npm run vendor:geometry` - a geocore request, never an edit here.
2. **The category name** in `TypeCategory` / `TYPE_CATEGORIES` and its pipeline in `engineKindOf`
   ([`../dentalTypes/typeFile.ts`](../dentalTypes/typeFile.ts)), then one row in `CATEGORY_TABLE` in
   [`purposes.ts`](purposes.ts): `retainer: { kind: 'aligner', label: 'Retainer', icon: 'retainer' }`. The app does
   not compile until every category has a row. A category with no built-in profile is listed only while one of its
   type files (`types/<category>/`) loaded - its first type is the one a case starts on.
3. **The icon** - the file `src/ui/assets/art/<icon>.svg` (48 x 48 pixel art on a 480 artboard, keeps its own
   colours; see [`../ui/assets/art/README.md`](../ui/assets/art/README.md)). Dropping it in the folder is enough:
   `src/ui/Art.tsx` loads every SVG there.
4. **The words** - the `label` is also its translation key: add it to `src/locales/ja.ts` and
   `src/locales/zh-Hant.ts` (Taiwan wording).

[`purposes.test.ts`](purposes.test.ts) fails if a row's icon file is missing or its label is untranslated, so a
category can never appear without its picture or its words.

**A type** (a named recipe inside a category, "Soft denture") is data, not code: save it from the workbench and
commit the file under `types/<category>/` - the app picks it up with no code change, with the name and the badge
(up to 5 characters) the user set. How, and what is refused and why: [`types/README.md`](../../types/README.md) and
`docs/TYPE-PIPELINE.md` section 8a.

## Vocabulary: what a screen is called, and when it gets a number

Settled 2026-11-12 (audit MIXO-14). The app's words had started to collide: **"Step 1" named both
the orientation stage and the rim mode**, so one job had one number on two different screens. Five
rules, so the next screen can be named without reopening this.

1. **The name is the identity; the number is only the position in this job's Back/Next sequence.**
   The same named step may carry a different number in another job — Supports is `Step 3` for an
   aligner and `Step 2` for a denture. That is one name in two positions, not a collision.
2. **Within one job, a number belongs to exactly one screen.** Only screens that Next lands on get
   a number at all.
3. **A detour entered from a step has a name and no number.** Rim define mode is the only one today,
   and `src/bench/README.md` had already called it "a detour off Step 1, not a step of its own" —
   the badge was the single place that disagreed, and it now reads `Define the rim`.
4. **The rail is never numbered.** It lists tools in dependency order (four for an aligner, two for
   a denture), not steps, so the rail and the badge cannot contradict each other.
5. **A step may be named after what it produces** — Supports, Support area. The meshes themselves
   are that word in lower case in running text.
6. **Steps exist only in Prepare** (2026-11-28, [`docs/EDIT-WORKFLOW-PLAN.md`](../../docs/EDIT-WORKFLOW-PLAN.md),
   agreed by Fable and Codex). A file that already has its supports opens in **Edit**: one screen titled `Editing`,
   no number, no Back, no Next, ending with `Discard changes` or `Done` (`EditEnds.tsx`, session `dentalEditing`).
   Every way out says what happened to the work, on the deck's status line.

| Thing | Name |
|---|---|
| orientation stage, badge | `Print angle · 1 / 3` (aligner) / `Print angle · 1 / 2` (denture) |
| rim mode, badge | `Define the rim` — no number, by rule 3 |
| area step, badge | `Support area · 2 / 3` |
| supports step, badge | `Supports · 3 / 3` (aligner) / `Supports · 2 / 2` (denture) — in Prepare only |
| a built file opened from the deck, badge | `Editing` — no number, by rule 6; keys `Discard changes` / `Done` |
| the way to the files from any step | the card's `×`, top right (`data-ui="step-close"`, named "Your files"); in Edit it is Done, in Prepare it says "Progress kept in this session." |
| rail tools | `Orient`, `Rim`, `Area`, `Supports` (aligner) / `Orient`, `Supports` (denture) |
| the generated meshes | "supports", lower case |

**What was deliberately NOT renamed, and why.** Every English string in this app is itself the
translation key, so a reworded string is a key change in `src/locales/{ja,zh-Hant}.ts` and often a
`scripts/walk.mjs` baseline too. "Supports" naming the rail tool, the step and the meshes is
ordinary English under rule 5, and splitting it would cost new translations in two locales and five
walk assertions to fix a word nobody misreads.

**The badge leads with the job, 2026-11-21.** The owner asked whether "Step 1" was still relevant: a number alone says where you are, not what you are doing. The badge is now the step's name, then its place - `Print angle · 1 / 3` - built by `stepTitle` in `DentalBar.tsx`. The names were already glossary keys in both locales and the count is digits, so no new translation was needed; the five `Step N · …` keys were deleted rather than left as dead entries. Rules 1-3 still hold: the number is the position, and the rim detour still has none.

The header's "Your files" key is hidden while a dental step is open; the same door is the card's `×` (`CloseStep`), which keeps the session exactly as the header key did (`openFiles` in `App.tsx`, one handler for both).

**And a dead surface the naming question uncovered.** `SettingsPanel` carried a `dentalMode` prop
with four branches — it hid five setting groups, dropped Preset and Roof/cage, and showed a line
reading "Dental contact area is set in Step 2… set in Step 3". `App.tsx` renders the panel inside
`editMode !== 'dental'` and never passed the prop, so **dental mode hides the whole panel** and that
variant could not render at all. Its one test was titled "during dental review" and proved a
configuration the app cannot reach. The prop, the four branches, the string in three languages and
the test are deleted: the app's real answer to "which settings show during dental review" is "none,
the panel is gone", and `DentalBar` plus `DentalSupportsStep` own those controls. Nothing can pass
`dentalMode` now, so the variant cannot come back by accident.

## The hooks: one job each

`App.tsx` is the composition root. Nearly everything it still does is wiring these together, which
is why the table below is the fastest way to find where a behaviour lives.

| hook | what it owns |
|---|---|
| `useImportFiles.ts` | **Import**: files to units on the plate — reading, the triangle, memory and plate refusals, placement, and what the status line says came of it. Owns the import plate ledger. |
| `useSupportBuilds.ts` | **When supports get rebuilt**: the settling delay per unit, the build a slid denture keeps when it is only moved, the empty entry a unit with no supports still needs, and the pruning of work for a unit that has left the scene. |
| `useSupportChecks.ts` | **The support check**: running it, the findings by unit, the list the panel may show, the re-check of an edited unit, and Fix (through `useFixSpot`). |
| `useFixSpot.ts` | Fix on one check finding: frames the spot, opens Support Edit Mode with Add waiting, and follows the support added through to the re-check. Called from `useSupportChecks`, not beside it. |
| `useRegenerate.ts` | Placement of automatic contacts: Generate and Regenerate, and the placement settings that regenerate by themselves outside a mode. |
| `queueSkips.ts` | Pure: which queued rebuilds a Discard cancels - one unit's, never the vendored queue's whole list (Codex R6). Tested. |
| `PanelBoundary.tsx` | **One panel's crash costs one panel.** A render throw inside the deck, the viewport, the job list or the settings panel leaves the others — and so the Save command — mounted, with a named sentence where the crashed region was. `src/AppBoundary.tsx` + `src/rescue.ts` stay the last resort, for a throw outside all four. It renders a FACE and not `null`, unlike the sibling app's version it was taken from: an empty region is indistinguishable from a region with nothing to show. |
| `useExport.ts` | Export: plans the files, builds them at full resolution in the export worker, hands them to the browser, and says what came out. |
| `useProjectFile.ts` | Save project and Open project: the scene as a `.mixodental` file and back. |
| `usePlateArrange.ts` | Laying the objects out so they do not overlap. There is no build plate — see the file's own header for what was retired and what seam is kept. |
| `useDentalFlow.ts` | Dental Steps 1 and 2 for an aligner: the print-angle scan, the detected rim, and the area. |
| `useDentalPreview.ts` | The debounced tip preview, with the exact unit and policy version it was placed on. |
| `useDentalTuning.ts` | The debounced worker retune behind Step 3's review controls. |
| `useAreaRisks.ts` | Step 2's overhang low points that fall outside the permitted area. |
| `useFreeTransform.ts` | Step 1's Free transform: off, asking, or on. Pure, so its transitions are tested without React. |
| `useDebugLayers.ts` | The Debug section's layers for the active model, computed only while it is open. |

`appShared.ts` holds what nearly all of them need: the runtime tier for the budgets, `triangleCount`,
`isAbort`, and the `SetStatus` type.

## Where a refusal goes, and why it is said twice

**A refusal that reaches only the status line has not reached the operator.** The status line holds
one message and the next thing to happen replaces it, so "nothing was written" can be erased by a
cheerful sentence about something else before anyone reads it. Both halves of that defect were
reproduced by fault injection on 2026-11-09 (`docs/reviews.md#2026-11-09-wiring-walk-dental-flow`
§6, walk checks `q1`/`q2`): two files dropped together, the plate ledger correctly refused the
second, and the winner's own heavy-model sentence then took the line.

So a refusal is said **twice**: to the status line, which is where the operator is looking at that
instant, and to the **job activity list**, which is where it stays. That list never drops a failed
row (`JobActivity.view` deletes only rows whose outcome is not `failed`) and surfaces one that ended
inside its show delay, so it is the screen that remembers.

| file | its part in that |
|---|---|
| `useImportFiles.ts` | `listBudgetRefusal` — a triangle, memory or plate refusal can happen before any worker starts, so nothing was ever listed. A file the WORKER refuses was always safe, and that asymmetry is what hid it. (Each cap is also re-checked after the read — see below.) |
| `exportOutcomeText.ts` | what an export wrote, or did not: the four refusal sentences and the partial-write one, pure, read by **both** screens. They live here because the activity list builds its text from an error CODE, and the generic "the export failed" it would otherwise reach is a second, vaguer vocabulary for an event the status line describes exactly. |
| `useExport.ts` | `sayOutcome` — one call that says it to both; `refuse(reason, name)` and the write loop's partial report are its two callers. |
| `JobActivity.tsx` | `failureText` prefers `storedExportOutcome` over the generic text, so the two screens cannot drift. `nextAnnouncement` (pure, tested) is what the hidden live region says: each job once, and EMPTY once nothing runs or ended badly - it used to keep "Building supports for X…" after the build had landed. |

### The import budget is checked twice, and the second pass is the real one

`useImportFiles` refuses a file from the header's **estimate** before anything is parsed, and again
from the triangles actually **read**. The first pass is a guess: an STL header can lie, and a glTF's
estimate may not be readable at all. So a cap enforced only on the estimate is a cap the real file
walks past — and the 2026-11-11 audit found exactly that (`docs/reviews.md#2026-11-11-cia-audit` MIXO-01): the
triangle and plate caps were re-checked after the read, the **memory** cap was not.

The rule now has a guard rather than a habit. `importCapacity.test.ts` reads the source and fails if
any `assert*Capacity` in the estimate branch is missing from the counted pass, so a cap added to one
pass and forgotten in the other cannot ship. It also pins the memory cap to the **file's own** count:
handed the drop's running total it would refuse a legal file because an earlier one was large, which
is the plate cap's job and not memory's.

Neither re-check can prevent the read — by then the mesh is in memory. What they prevent is the scene
accepting the file, and every later pass over it.

### Two more of the same defect, found the same way on 2026-11-09 (§6b)

**A write that stopped part way (W-11).** The export hands each file to the browser in a loop of
`<a download>.click()`, so the first file is on disk before the second hand-over is attempted — the
one place this code commits more than once. A throw in that loop reached the generic catch, which
says *nothing was saved*: true of every export failure that happens before a byte is written, and
false here. The loop now records what it handed over. The trap is written where the mistake would be
made: **a browser that blocks quietly does not throw**, so this is the narrow claim that what the
loop MANAGED to hand over is what the operator is told about, not a guarantee that every file landed.

**The list was not on the deck at all (W-12), and then said the wrong thing (W-13).**
`JobActivityPanel` is rendered inside the viewport, and the viewport is not rendered while a start
screen is up — so the screen that remembers did not exist on the deck, which is where the longest
background work in the app runs. It is mounted there too now (`App.tsx`, two exclusive mount points,
one singleton registry). Fixing that put a sentence on screen that had been unreachable: every
dental analysis kind inherited the "support build" vocabulary, because `failureText` defaulted an
unknown context to `build`. `workers/analysisJobVocabulary.ts` maps each kind to a vocabulary that is
true of it, total by type.

**What this fix is not.** The activity list is dismissible and session-scoped: a project reopened
tomorrow does not know its last export was refused. A persistent mark on the unit is scene state
with save-file consequences, so it is written down as debt with its reason (the review's "what runs
next") rather than taken quietly.

## Why a hook and not a module function

Each of these is a closure over the app's refs and setters — `sceneRef`, `sessionRef`, `send`,
`dispatch`, `setStatus`. A plain function would take all of that as arguments on every call, so the
hook is the honest shape. What is *not* a closure over app state goes in a plain module beside it
and is tested without React: `startDrop.ts`, `openProject.ts`, `hint.ts`, `dentalPlacementSeed.ts`,
and the pure parts of `useFreeTransform.ts`.

Each hook takes ONE `host` object with a documented field per dependency, rather than a long
positional list. Adding a dependency then shows up as a named field at the call site in `App.tsx`
instead of a new argument in the right slot.

## Two rules these hooks are built around

**A fact and a verdict must not share a word.** `useSupportChecks` keeps a finding tied to the
particular unit version and the particular build it was found on; when either moves on, the finding
is out of date and the list says so. This is the same discipline the deck's rail follows
(`src/deck/README.md`) and the reason `src/items/rowState.ts` has nine states rather than one
"status".

**A module hands back LESS than it was given.** This is the test applied before every extraction
here, and it is why the support build MAP stayed in `App.tsx` while its scheduler and its derived
views left. Count the host fields in against the values out: `useImportFiles` is eleven in and two
out, `useSupportBuilds` nine in and nothing out, and both earn their place. A hook wrapped round
`built`/`failedBuilds` would be about twelve in and ten out, because thirty-odd sites in `App.tsx`
and three other hooks read those maps — that is a hub, and moving a hub is motion, not modularity.

**Pass the maps, not a callback over them.** `useSupportChecks` takes `built` and `failedBuilds`
rather than a `buildSettled` function. A callback recreated on every render is never equal twice, so
putting one in an effect's dependencies would rebuild the re-check timer on every render and defer
the re-check for as long as the app kept rendering. The maps compare by identity, which is the
question actually being asked. The hook's own docstring says this where it would be changed.

## What is still in `App.tsx`

Not everything that should be here is. `App.tsx` still holds, as named debt:

- **The support build map** — `built` and `failedBuilds` themselves. These stay, and that is a
  decision rather than a leftover: the map has thirty-odd read sites in `App.tsx` and three hooks
  already take it as input, so a hook around it would hand back nearly everything it was handed. A
  module is worth making when its output is NARROWER than its input, and this one's would not be.
  What *was* pure has already left: everything the app reads off a build now lives in
  `src/plate/buildViews.ts` and is tested without React.
- **`forgetUnit`** — one call that reaches the preview worker, the export worker, the analysis
  worker, `useRegenerate`'s `forgetPlacing` and `useSupportChecks`'s `forgetProblems`. The app has no
  single notion of "a unit left the scene", and that absence is the real debt here, not the length of
  the function. It is left visible in `App.tsx` on purpose: buried inside a hook it would look
  settled. (`useSupportBuilds` no longer adds to it — it clears its own timers, which is why that
  hook's one caller is also the only place a departure is noticed.)
- **`startItem`** — what a press from the deck does: which unit is opened, and (since E4) which tool
  the press may enter. It is wiring by definition — it reaches the scene, the session, the flow hook
  and the start screen. Its one rule is E4's: Rim on a row the detector flagged `no-rim` goes to rim
  drawing rather than back through a detection (`src/deck/README.md`). When the workspace replaces
  the deck, this is what `openTool(tool, unitId)` takes over
  (`docs/design.md#2026-11-07-import-and-items-flow` §10).
- **Two invariant effects about units leaving**, and they are here because they need the SCENE and
  the SESSION together, which is what the composition root has:
  - closing the last model returns to the start and leaves any step;
  - **the dental flow cannot be open on a unit that is not on the plate** (W-09). A guard in
    `startItem` cannot do this job: `sceneRef.current` is a render behind, so it cannot see a
    removal dispatched in the same tick as the press. The effect runs on rendered state, so it does
    not care which actor won or in what order, and it RECOVERS — the flow closes and the deck comes
    back — rather than refusing. Both effects are the same shape and should stay next to each
    other; a third would be the signal that "a unit left the scene" wants a notion of its own, which
    is the debt `forgetUnit` above already names.
- **`runCommand`** — the registry switch. It is flat and readable where it is; moving it out would
  need a dependency object of thirty-odd fields, which is not obviously an improvement.
- **The scene history and session reducers**, the keyboard effect, and the JSX.

## The export now costs one file at a time, not the whole case

`exportBatches.ts` is the rule, as a plain function: one `ExportFilePlan` with only the jobs that
file names. `useExport.ts` walks those batches, builds one, judges it, hands its bytes to the
browser, and lets them go before asking for the next.

**Why it was split.** `exportFiles` took the whole case in one call: every unit's supports built at
full resolution and every STL buffer held at once until the last one finished. On a thirty-model case
that peak is of the order of a gigabyte of ArrayBuffers in one tab — and an export is the LAST thing
anyone does with a case, so the memory is at its highest exactly when the failure costs the most
work. The deck's auto-gen queue is what made thirty-model cases ordinary rather than theoretical.

**What it changed, said rather than left to be found.** A refusal part way through now leaves the
earlier files already handed over, where the single call refused the whole case before writing a
byte. That is reported as a **partial export** — the same report a blocked download gets — and it is
the better trade: four valid files plus a named refusal beats throwing away four valid files because
the fifth could not be judged. The gate itself is unchanged and still runs BEFORE that file's bytes
go anywhere.

**What it did not change:** the sink. Each file still goes to the browser as a download, in the same
order, with the same number of hand-overs, so everything the audit established about committing more
than once (walk `r1`) holds exactly as written. A folder chosen once through `showDirectoryPicker`
would be better still and would fix Chrome's refusal of several automatic downloads from one gesture
— it is not taken because the picker opens a native dialog no automation can answer and the walk
drives that very button.

**The denture path is left whole.** `dentureExport` takes the case together and builds in its own
worker with its own policy; splitting it is a change to that flow and belongs with it. A denture case
is one or two models, so the peak this fixes is not its peak either.

## Back out of Step 3 asks about the build now, not only the hand edits

`backLosesWork` replaced `backNeedsConfirm` at the door - and the first version of it, and of this
paragraph, was **wrong about where Back goes.** An ALIGNER's Back from Step 3 lands on **Step 2**
(`stageBeforeSupports('reference-aligner') === 'area'`, which the repo's own test states), so nothing
re-orients and the supports stay. Only a job with no area step - a denture - reaches the orient
stage, and there the owner's rule bites: *"once support generated, orienting is not allowed and it
will remove all support"*.

So the build is at stake only when `backEntersOrient(profile)` is true, and the dialog says which of
the two it is rather than claiming a re-orient that is not going to happen. Walk `x12` asserts both
halves: that it names the hand edits, and that it does not say "re-orient". `flow.test.ts` pins the
rule for both jobs - it is cheap, pure, and fails the moment the stage spine changes, which the
browser walk could only ever have caught as a sentence.

The free-transform gizmo's status line asks the same function the reducer obeys (`reorients`), so it
reports a deletion when there is one and keeps quiet on a spin about the plate's vertical, which
keeps the supports.

## File index: every component and helper in this folder

The sections above explain how the pieces fit. This table is the plain list, so a file can be found by name.
Each `x.tsx` or `x.ts` below has its `x.test.*` beside it where one exists. One line each, from the file's own
header; open the file for the rest.

| File | Job |
|---|---|
| `StartScreen.tsx` | the first screen: what are you making, and the drop zone |
| `PurposeSelect.tsx` · `PurposeMenu.tsx` · `PurposeKeys.tsx` | the "What are you making?" choice: the select, its menu, and the key caps on each choice |
| `DentalSteps.tsx` | the dental steps' shared dock pieces, including the blocking wait (the one moment nothing else can be done) |
| `DentalReviewBlocks.tsx` · `ReviewSummary.tsx` | the blocks of the supports step's side panel, shared by the aligner's Step 3 and the denture's Step 2; and the one-sentence verdict with the action that answers it |
| `EarlierChoices.tsx` · `RestoreStepButton.tsx` | Edit's earlier choices (the steps a built file was made through, offered back as named actions that say what they cost); and putting a dental step back the way it began |
| `OrientationBar.tsx` · `EditBar.tsx` · `ZonesBar.tsx` · `SurfaceBrushBar.tsx` · `ShapeBand.tsx` | Step 1's free-transform and orient bar; Support Edit Mode's frame, badge and tools (one switch of four: Add / Remove / Select / Drag over, the same in a dental step's panel, round 42); Zones mode's frame and bar; the shared brush controls for a surface painter; and the first row of the right panel (how many supports follow the defaults) |
| `ModeEntry.tsx` · `CommandButton.tsx` | the buttons that enter a mode and run a registry command, resolved from `@mixo-geocore/editing/commands` |
| `SettingsPanel.tsx` · `PlatePanel.tsx` · `ObjectList.tsx` | the left panel: support settings, plate layout, and the list of objects |
| `ProblemList.tsx` · `problemText.ts` | the check's findings and the words for each |
| `SceneLegend.tsx` | the colour legend of what the scene is drawing now |
| `Panel.tsx` · `Field.tsx` · `NumberField.tsx` · `RangeField.tsx` · `Segmented.tsx` | the controls every panel is built from: a titled block, a labelled row, a number box, a slider, a button group |
| `ConfirmModal.tsx` · `TermsDialog.tsx` · `UndoToast.tsx` | the modal question, the terms of use, and the undo toast |
| `LanguageSelect.tsx` · `BrandLogo.tsx` · `KeyCaps.tsx` | the language picker, the wordmark, and a shortcut drawn as key caps |
| `DebugSection.tsx` | the Debug section of the 3D view: collapsed, display only, shows what the app decided |
| `ObjectViewport.tsx` | the three.js 3D view; `ObjectViewport.test.ts` covers its pure helpers |
| `BabylonObjectViewport.tsx` | the Babylon 3D view that is replacing it (see `../ui/renderer.ts` for which one draws) |
| `viewParity.test.ts` | the view-framing numbers against `@mixo-geocore/editing/view` |
| `formatTime.ts` | a duration in plain words ("12 s", "1 min 5 s") |
