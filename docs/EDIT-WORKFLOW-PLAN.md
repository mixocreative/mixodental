# Edit workflow plan - editing a finished file without walking the steps

Status: **AGREED 2026-11-28, being built.** Decided by Fable and Codex agreement (owner's delegation, 2026-11-27);
their votes are in section 6 and the decision in section 7. Sections 3 and 4 are the proposal they voted on, kept
as written so the votes can be read against it.

## 1. The owner's words (2026-11-28)

> on deck, currently user directly goes into orientation, edit support, but it still says steps inside the modes,
> and it is confusing because the next and previous button still goes thru the steps ... it should only allow user
> to edit support settings as user only move support, add or remove support, or overall support settings, or
> individual support settings, not to walk thru all steps again. unless user want to adjust entire process. and
> user may accidentally just exit without know if edits were saved or discarded ... must rethink workflow, what can
> be edited, how to adjust each part, and when would user actually go thru entire thing in steps, or when to not
> call them steps.

> redraw the rim is messy, it should be edit rim, in edit rim mode, user can re-autodetect rim again, edit the
> detected rim, or humanly define rim by hand, it should not add some sort of rim randomly, and it confuses because
> the original auto detected rim stays and new edit rim auto add sth a small in the middle

## 2. What the app does today (measured, file:line)

**Opening a file from the deck.** The card's open key, Enlarge's Open and the footer Start all call `startItem`
(`src/App.tsx:1374`). A file with supports lands on the Supports step (`opensAtSupports`, `src/dental/flow.ts:129`),
badge "Supports - 3 / 3" (aligner) or "2 / 2" (denture); without supports it lands on Step 1 (print angle). The key
reads "Edit supports" when built (`src/items/ItemRow.tsx:198`).

**Back and Next still walk the sequence from there** (`src/dental/editingMode.ts:393-420`, `App.tsx:1132-1183`).
Back from Supports goes to Support area (aligner, supports kept, hand edits discarded after a confirm) or to the print
angle (denture, supports removed). Back at Step 1 returns to the deck - on an aligner Step 1 is Rim since round 38, and
Back on the print angle opens it (round 39, `docs/design.md`).

**What can be edited on the Supports step** (`src/components/DentalSupports.tsx:63-96`): an "Adjust" fold with the
edit tools (Add/Select, click adds or removes, click reach, delete selection - `EditBar.tsx:63-105`) and the
whole-file support settings (tip size, pillar size, lift height, raft, tree branches, cross-braces). Tip drag moves a
support (`src/supports/tipMove.ts`). **Per-support settings exist (`contactSettings/set`) but are reachable only on
the bench** (`SettingsPanel` renders them when `editMode !== 'dental'`, `App.tsx:2114`).

**Leaving.** Three ways, three meanings, and none of them says what happened to the work:
- **Header "Exit"** removes the supports and dental settings (a confirm says so) and lands on the bench, not the deck
  (`src/dental/flow.ts:217-227`, `App.tsx:716-729`).
- **The step card's x** (and "Your files" where shown) returns to the deck and KEEPS everything in memory, silently
  (`openFiles`, `App.tsx:1640`).
- Escape walks a ladder down to `dental.back` (`editingMode.ts:525-545`).
- Nothing is ever written to disk except by Save project / Export STL; there is no autosave (`src/rescue.ts:6`).
  The only "saved" wording is the finish status "Export STL or Save project to keep it".

**Undo** has a floor per step, reset on every step entry and on reopen ("Nothing to undo here: leave the mode to undo
earlier steps", `App.tsx:986`).

**Rim.** "Redraw the rim" / "Draw the rim" (`editingMode.ts:721-752`) opens "Define the rim" on Step 1.
- **The seed is the defect the owner saw.** On the reference aligner the engine's detected `rim` is a
  `projection-fallback` boundary: 158 points that all lie inside about 2 mm at the front of the arch. `seedRimDraft`
  turns it into 19 handles stacked on that spot ("sth small in the middle"). The line the operator actually SEES as
  the detected rim is something else: the support area's contours (`DentalRegionLines`, `region.outerEdges` /
  `openingEdges`). Walk check u9b counts the seeded handles (8 to 24) and never asks where they are.
- A draft survives Cancel and is drawn on Step 1 beside the detected outline (`UnitObject.tsx:653-663`); a touched
  draft is never replaced on the next entry (`App.tsx:1282`, `useDentureRim.ts:43`).
- The rim panel always says "Orientation could not find a rim on this aligner, so you draw it here", also on a redraw.
- There is no re-detect action.
- Under `?renderer=babylon` the detected rim stays drawn during rim mode.

## 3. Proposal

### 3.1 Two ways to work a file, named for what they are

| | **Prepare** | **Edit** |
|---|---|---|
| when | a file with no supports yet; or the operator chose "Start over" | a file that has supports (the deck key "Edit supports", Auto-gen's cards, a finished file) |
| shape | the guided sequence, numbered: Print angle - Support area - Supports, with Back/Next | ONE screen, no numbers, no Back/Next |
| header | "Prepare <file> - Step n / N" | "Editing <file>" |
| ends with | Done (supports built, back to files) | Done (keep changes) or Discard changes |

The step badge and Back/Next exist only in Prepare. "Step" is never said in Edit.

### 3.2 What Edit offers, in one panel, cheapest first

1. **Supports** - select, move a tip, add, remove (today's edit tools, opened rather than folded).
2. **Settings for this file** - the whole-file support settings (today's list).
3. **Settings for the selected supports** - tip size, pillar size and the rest that `contactSettings/set` already
   carries, shown when supports are selected (today bench-only).
4. **Earlier choices**, each a labelled action that says what it costs before it runs:
   - **Edit rim** (aligner and retainer) - the rim mode of 3.3; on Done the supports are rebuilt along the new rim,
     replacing hand edits (the action's line says so).
   - **Edit support area** - opens the area tools; on Done the supports are rebuilt (same warning).
   - **Change print angle** - removes the supports and starts Prepare at Step 1 (a confirm names the loss).
   - **Start over** - the whole Prepare sequence from Step 1, supports removed (confirm).

### 3.3 Edit rim - one mode, three ways, nothing added on its own

- The name is **Edit rim** everywhere (key, badge, hint). No more Draw/Redraw/Define split.
- It opens with **the rim in force** as draggable points: the operator's own drawn rim if there is one, else the
  detected rim **as the operator sees it** (the support area's outer contour for an aligner; the detected lines for a
  denture). Never from a `projection-fallback` boundary.
- While it is open, **only the editable rim is drawn**; the detected outline is hidden in both renderers.
- Its tools: drag/add/delete points (today), **Detect again** (replaces the points with detection's rim, one undo
  step), **Clear** (start by hand).
- **Cancel discards the drawing** (the rim in force is untouched, nothing left behind on the screen); **Done** makes
  the drawing the rim.
- The panel line says what this is: "Edit the rim: drag a point, click the line to add one, Detect again, or Clear
  to draw it by hand." The "could not find a rim" line only when detection really found none.

### 3.4 Leaving - every exit says what happened to the work

- In **Edit**: **Done** keeps the changes and returns to the files, with a status line "Changes kept on <file>.
  Export STL or Save project to keep them on disk." **Discard changes** restores the file exactly as it was when Edit
  opened (a snapshot of the unit), after a confirm when there are changes. The card's x is Done's twin only when
  nothing changed; with changes it asks "Keep changes / Discard changes / Stay".
- In **Prepare**: the x keeps the progress (today's behaviour) and says so: "Kept <file> at Step n. Open it to go
  on."
- The header **Exit** (strip dental settings, go to the bench) leaves both screens; it becomes **Remove supports**
  on the deck card's menu, where its cost reads plainly.
- The deck card shows **Edited, not saved** when the scene differs from the last Save project / Export.

### 3.5 Undo

In Edit, the undo floor is the state at open, so Undo can walk back everything done in this Edit session across all
four parts; Discard changes is the one-press version. Prepare keeps today's per-step floor.

## 4. Questions for the vote (answer each: agree / change to ... / reject, with one reason)

- **Q1** The Prepare / Edit split of 3.1, and the rule that Edit has no step numbers and no Back/Next.
- **Q2** The contents and order of the Edit panel (3.2), including per-support settings in Edit.
- **Q3** What each "Earlier choices" action costs: Edit rim and Edit support area rebuild the supports (hand edits
  replaced, with warning); Change print angle and Start over remove the supports and enter Prepare.
- **Q4** Edit rim as written in 3.3: seeded from the rim in force / the visible detected contour, detected outline
  hidden while open, Detect again, Clear, Cancel discards.
- **Q5** Leaving as written in 3.4: Done / Discard changes with a snapshot; the x asks only when there are changes;
  Exit moves to the deck card as Remove supports; the "Edited, not saved" chip.
- **Q6** Undo as written in 3.5.
- **Q7** Build order. Proposed: (a) the Edit rim fixes of 3.3 first - they are defects today; (b) Edit screen without
  Back/Next plus Done / Discard and the x rule; (c) per-support settings in Edit; (d) "Earlier choices" actions;
  (e) Exit to Remove supports and the deck chip.

## 5. What this plan does not change

The engine, `vendor/`, the support algorithms, Export STL, Save project, the bench, and Prepare's own steps.

## 6. Votes

### Round 1 (2026-11-28) - Fable and Codex, independently, same brief

| | Fable | Codex | agreed |
|---|---|---|---|
| Q1 Prepare / Edit, no numbers or Back/Next in Edit | AGREE | AGREE | **yes** |
| Q2 panel | same order; Earlier choices in a closed fold; drop Start over | tools, file settings, selected-support settings only with a selection; Earlier choices a short list below | order **yes**; fold and Start over **no** |
| Q3 costs | rebuild only if rim/area really changed; Edit support area aligner/retainer only | keep supports until a rebuild succeeds, then replace as one undo step | **yes**, both rules |
| Q4 Edit rim | agree, Done on an untouched seed is a no-op; seeding from the area outline unproven - prove the round trip | seed from the rim the policy really uses; Detect again replaces only after detection succeeds | seed source **no** (round trip asked); the rest **yes** |
| Q5 leaving | x always keeps, with a status line; Discard its own button; Exit to Remove supports | Done, Discard and an x prompt when changed; label project save apart from STL export; Prepare x "Progress kept in this session" | Done + Discard with confirm **yes**; x rule **no** |
| Q6 undo | one floor set at open; Discard restores directly (history caps at 100) | one Edit-session floor; each successful rebuild one undo step | **yes** |
| Q7 order | rim fixes first; Exit move early | Edit session, snapshot, exit, undo floor first; then rim | **no** |

Both also flagged: the undo floor resets on every stage change (`flow.ts:238`); "Edited, not saved" is ambiguous after an
STL export and the dirty flag is scene-wide (`useProjectFile.ts:42`); Prepare's reopen always starts at Step 1, so
"Open it to go on" would be false.

### The round trip, measured (`src/dental/rim/seedFromContour.real.test.ts`, reference aligner)

Detection's rim is `projection-fallback`; the area's outer outline is one closed loop of 217 mm. Seeding Edit rim
from the outline gives 23 handles along the line the operator sees; from the detected rim, 19 handles in one spot.
**Pressing Done on EITHER seed turns the detected area (14,141 faces) into an area of 0 faces**: a drawn rim makes a
manual-area policy, whose area is only what is painted (`manualArea.ts`). So on an aligner whose area was detected,
"Redraw the rim" has always replaced the detected support area with an empty one, and no seed can fix that - the
engine has no call that turns an edited outline back into a detected-style area.

### Round 2 (2026-11-28) - both saw the other's round-1 reasons and the measurement

| | Fable | Codex | agreed |
|---|---|---|---|
| R1 Start over | drop | drop | **drop** - Change print angle already does it |
| R2 Earlier choices | visible list | visible list | **a short visible list below the tools and settings** |
| R3 x in Edit with changes | keeps, status line, no dialog | keeps, status line | **keeps, with "Changes kept on <file>. Save project to keep them on disk."** |
| R4 order | session first | session first | **Edit session, then Edit rim, then per-support settings, then Earlier choices, then deck labels** |
| R5 Edit rim on a detected aligner | (a) + make the bypass of `DetectedAreaExistsError` an explicit named choice; Discard and Undo restore the detected policy | (a) | **(a)** with Fable's two conditions (Codex: "that replacement must be an explicit choice") |
| R6 Prepare's x | "Progress kept in this session" | same | **agreed** |
| R7 header Exit | to the deck card as Remove supports | same | **agreed** |
| R8 deck chip | per file vs the last Save project; "STL exported" apart | same | **agreed** |

## 7. What was decided - the build

Everything in this section is agreed by both reviewers (round 1 where both agreed, round 2 for the rest).

1. **Edit session** (a file that has supports, opened from the deck): one screen titled "Editing <file>", no step
   number, no Back, no Next. Its undo floor is set ONCE at open and survives the Edit rim / support-area detours.
   A snapshot of the unit at open backs **Discard changes** (confirm when there are changes; restores directly, never
   by walking Undo - history holds 100 steps). **Done** and the card's **x** both keep the changes and say so:
   "Changes kept on <file>. Save project to keep them on disk." Esc in Edit: clear the selection, then the Select
   tool, then nothing - never Done or Discard.
2. **Edit rim** - one name everywhere.
   - On a **denture**, and on an **aligner whose rim was drawn by hand**: the rim in force as draggable points,
     Detect again (replaces the drawing only once detection succeeds), Clear, Cancel discards the drawing, and Done
     on an untouched seed changes nothing.
   - On an **aligner whose support area was detected**: the detected outline is shown, not as points. It offers
     Detect again, and **Draw the rim by hand**, which first says "This replaces the detected support area; you then
     paint where supports may go" - an explicit choice that is the only path allowed past `DetectedAreaExistsError`.
     Discard and Undo bring the detected area back. A geocore request asks for an engine call that turns an edited
     outline back into an area.
   - While Edit rim is open only the rim being edited is drawn, in both renderers.
   - **Detect again is never a dead key** (owner, 2026-11-29, Fable's vote over Codex's "hide it"): on the detected
     rim it runs detection in the worker and says whether it found the same rim, none, or a different one
     (`src/dental/rim/detectAgain.ts`). A different rim is taken only from Step 1's detour; inside an Edit detour the
     line names Change print angle, the way that takes it. The same holds for a DRAWN rim inside an Edit detour, where
     the key used to be off with "Detection runs from the print angle": it runs, and the drawing is never replaced
     from there ("No rim was found. Your drawing is kept." when it finds none).
3. **Settings for the selected supports** in Edit, shown only while supports are selected.
4. **Earlier choices**, a short visible list: Edit rim; Edit support area (aligner and retainer); Change print angle
   (removes the supports and starts Prepare at Step 1, after a confirm). A rebuild replaces the supports only once
   it succeeds, as one undo step, and only when the rim or area really changed.
5. **Deck**: the header Exit leaves both screens and becomes **Remove supports** on the deck card (with its
   confirm); Prepare's x says "Progress kept in this session"; a per-file chip "Not saved in a project" (against the
   last Save project) with "STL exported" shown apart and never clearing it.

## 7a. Rim editing without gaps (owner's review 2026-11-29; Fable and Codex agree unless marked)

The owner's report, on an aligner with a palatal hole: only the hole's edge was outlined, Detect again was greyed,
a shape with holes has several rims, and drawing should snap to whole loops, follow the surface between points,
allow open lines and several lines, keep its points editable, and offer Detect inside drawing.

**Why it failed - CORRECTED the same day.** The first reading blamed `trace_rim` (engine `dental/rim.rs`), which
does keep only the smaller of a loop pair - but that loop is not what Edit rim draws on a detected area. A detected
aligner area is a two-contour region (`dental/region.rs` `detect_region`): `outer_contour` is the trim line and, on a
ring shape such as the owner's and the reference aligner, `central_opening` is the hole. BOTH were found and BOTH
drawn - the outer one in ink ("edge of that area") and only the opening in the rim colour, so the operator read the
hole as the whole rim. Fixed in the host: in Edit rim both loops wear the rim colour, in both renderers
(`DentalRegionLines` `bothRim`, `BabylonObjectViewport.tsx`); seen in the walk shot `ux-u9b-edit-rim-detected.png`.
Still true: the drawn rim (`PrintUnit.rimDraft: SurfacePath`) is one path, its segments a Catmull-Rom curve projected
by rays, and a missed projection keeps the straight-line position, so a segment can leave the surface.

**The agreed model.** A rim is a list of paths - closed loops and open lines - each with its role explicit (outer,
hole, open line). A segment is a chain on the mesh that prefers the edge and REFUSES rather than lift. Points stay
draggable after drawing; Detect is offered inside drawing and keeps the drawing when it finds nothing; every change
is one undo step. Done accepts only what the engine validates for the dental type and names the line that blocks it.

**What must not move until the engine can carry it.** "Draw the rim by hand" stays the explicit, named choice
before any edit of a detected rim: today a drawn rim's area is paint-only, so an edit that silently replaced the
detected area would turn 14,141 faces into none - the contradiction both reviewers named. It is removed in the
step where an area can be built from edited loops.

**Order, each step shippable and tested on its own.**
1. Host: Detect again never dead (built, above). Every boundary the detected area already has stays drawn - the
   area's outer edge in ink, the opening in the rim colour (`DentalRegionLines`).
2. ~~Geocore request: every rim loop~~ - WITHDRAWN: region detection already returns both loops (above); the
   display was the gap, fixed in the host.
3. Geocore request: surface-bound segments with whole-loop snap; the host's draft becomes a list of paths.
   **Segments BUILT 2026-11-29** (owner's "yes"; Fable and Codex voted to start): geocore `surface_path`
   (c6ea381, wasm a0c0130, graph cached per mesh c15409c - 459 ms a call became 4 ms on the reference aligner,
   `scripts/perf/surfacePathBench.ts`). The drawn line, the pick and Done share one on-mesh sampler
   (`core/surfacePath/spanSampler.ts`, `dental/rim/meshChain.ts`, `components/viewport/rimSpans.ts`), in both
   renderers: a segment follows the mesh and its creases and cannot cut through the model. Still to do: whole-loop
   snap (`edge_loop_near`) and several lines / open lines (undo per path is not designed yet).
   **Round 12 (2026-11-29), owner asleep, both agree:** Snap rim is a key that ARMS the next click (Esc or a second
   press puts it down), which replaces the drawing as one undo step and, on a refusal, says why and keeps the
   drawing. Several lines: the draft becomes a list of `{ path: SurfacePath, role: 'outer' | 'hole' | 'open' }`, every
   edit one scene command on the whole list; the ACTIVE line is drawing state in the hook, clamped after undo, never
   history; a role is written when the line is made or closed and never re-derived (Fable: deleting the outer loop
   must not promote a hole); an old single path loads as one entry. Step 4: split (Fable wait, Codex start) - waits.
   **Snap rim BUILT 2026-11-29** (`dental.rim.snap`, `dental/rim/snapLoop.ts`, `useRimDrawing` `onRimPoint`, both
   renderers). Measured before shipping (`scripts/perf/snapLoopProbe.ts`): every one of the 27 local real scans is a
   CLOSED shell, and of 324 clicks on crease vertices `edge_loop_near` refused 296, found a 3-vertex noise triangle 27
   times and a rim once - a dead control. **Round 13, both agree:** an armed click takes the nearest CLOSED loop of the
   aligner's DETECTED area (outer outline or opening, `contourLoop.ts`, the lines Edit rim draws - at Step 1 the
   preview's) and falls back to `edge_loop_near` only without one; no loop under 10 mm round is a rim. Walk u5c2/u5c3
   (refusal and Esc on the cube), u9b3 (the reference aligner's loop taken as 23 handles, shot `ux-u9b3-snap-rim.png`),
   and `seedFromContour.real.test.ts` (the snapped loop builds a rim). Not done: junction-walking in `edge_loop_near`
   (both: no measured case needs it, and it could follow a plausible wrong branch).
4. Geocore request: an area from several loops (extends `docs/handoff/geocore-area-from-outline.md`); then the
   detected rim opens editable and `dental.rim.drawByHand` goes.
   **Pure host model BUILT and pushed 2026-11-30:** `dental/rim/rimLines.ts` (the round-12 list), not wired - the scene
   still stores one path. **Round 14:** Fable changed to start (the role list now exists), so both agree; condition:
   build against `{ path, role }` and do NOT wire into this app until the owner has reviewed steps 1-3.
   **Engine BUILT 2026-11-30, geocore LOCAL commits f4ad81c + a395aae (not pushed, geocore rule 5):**
   `region_from_loops` / wasm `dental_region_from_loops` routes drawn loops onto mesh edges and cuts with detection's
   own `classify_faces`. Measured on the reference ring: the scan is genus 2 (one tiny tunnel), and an outer loop
   routed freely between sparse handles passed the tunnel on the other side and was refused (`loops-bound-no-region`).
   **Round 15, both (a):** an optional preferred contour (the detected one), followed only by spans whose two handles
   are on it - then sparse loops keep 99%+ of the area and a moved handle moves it. Next, after the owner's review:
   push geocore, vendor, wire `rimLines` into the scene, the dock and both renderers, and Done builds the area from
   the loops (open lines refused by name).

Not designed yet: undo granularity per path; what replaces the projection-fallback detection path.

## 8. Build log

| part | state | where |
|---|---|---|
| 1 Edit session | **built** 2026-11-28: `dentalEditing` set only by `openDentalSupports`; badge `Editing`, no Back / Add another / Export / OK; `EditEnds` (Discard changes, Done) in both supports panels; the floor holds across Edit's detours; Discard restores the floor directly after a question; Done, Discard and the x leave a line on the deck (`leaveFor` in App.tsx); Esc stops at Select; Adjust opens by default | `editingMode.ts`, `EditEnds.tsx`, `App.tsx`, `editSession.test.ts`, walk m12b / m12c |
| 2 Edit rim | **built** 2026-11-28: one name, Edit rim (key, badge, panel); session `dentalRimCase` (`detected` / `by-hand` / `edit` / `none-found`) set by how the mode opened; a detected area opens on its edge, read-only, in both renderers, with Draw the rim by hand (its key names the cost) and Detect again (since 2026-11-29 it runs and compares - section 7, `detectAgain.ts`; it was off with "This is the detected rim already."); a rim the operator drew opens as its own points, and a detected rim is never seeded; Cancel discards the drawing; Done on an untouched seed changes nothing; Detect again replaces a drawing only when detection finds a rim (aligner: Step 1 detection again; denture: the worker's rim) | `editingMode.ts`, `App.tsx` (`dental.rim.enter`, `detectRimAgain`), `useRimDrawing.ts`, `useDentureRim.ts`, `DentalRimStep.tsx`, `UnitObject.tsx`, `BabylonObjectViewport.tsx`, `rimStage.test.ts`, walk u9b and the renamed rim checks; geocore request `docs/handoff/geocore-area-from-outline.md` |
| 3 per-support settings | **built** 2026-11-28: "Selected supports" in Edit only, only while supports are selected: the count, the selection's own Tip size (the one per-support key the dental panel shows; pillar thickness is shared, `SHAPE_KEYS`), a line when the selection is mixed, and "Use the file settings" for supports with their own. Writes through the bench's `onShapeChange`. Proved by component tests, not yet by a walk (the pane cannot drag-select). ja / zh-Hant written by hand on the glossary (Gemini was down): re-check with Gemini | `DentalReviewBlocks.tsx` `SelectedSupportsBlock`, `App.tsx`, `DentalReviewBlocks.test.tsx` |
| 4 Earlier choices | **built** 2026-11-29: an "Earlier choices" list under Adjust, in Edit only: Edit support area and Edit rim (aligner and retainer; dentures left out of this build, Fable round 1) as DETOURS - badge without a number, Cancel and Done in words, Restore step hidden, the undo floor unmoved; Cancel restores the file as the detour found it (`detourStart`); Done rebuilds only when the scene changed, through the ordinary placement, which replaces the supports only when the area has tips; Edit rim's Done goes on to the area detour. Change print angle asks, runs Exit's commands and opens the file again, which is Prepare at Step 1 | `editingMode.ts` (`editDentalArea`, `detour()`), `App.tsx` (`detourStart`, `changeAngle`), `EarlierChoices.tsx`, `DentalBar.tsx`, `editSession.test.ts` |
| 5 deck: Remove supports, chip | **done**, 2026-11-29 (UX sweep night batches 2-4): the deck card's Remove asks on a file with dental work - Remove supports / Remove file / Keep (Fable P5a; walk m12e, x18b, x18b2); the header Exit is gone from the dental screens, with `dental.exit`, its question and `leaveDentalFlow` (walk u1 asserts it); the bench is reached from the deck by Back, then Any model. The "Not saved" chip is built (P5b, walk m12f). "STL exported" is built too (night batch 7, walk x18c): the export reports what a full export wrote. | `App.tsx` `removeFileSupports`, `ItemRow.tsx` `saveState` |
