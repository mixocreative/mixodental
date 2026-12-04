# src/dental: the aligner workflow

The dental flow's aligner job: the edit mode and its command registry, the Step 1 orientation evidence,
the support area, and rim define mode. The denture job lives in `src/denture`; the docks and the
viewport live in `src/components`. Engine calls go through `@mixo-geocore/host`, never direct.

The flow is a state machine, not a set of screens. The dental edit mode (`editingMode.ts` and the four files it is made of, below) owns the stages
(`aligner → area → review`, with `rim` as Step 1's detour) and every command, key and refusal
that belongs to them; everything else here is either a pure helper it reads or a piece of one stage.

**Two ways through it** (2026-11-28, [`docs/EDIT-WORKFLOW-PLAN.md`](../../docs/EDIT-WORKFLOW-PLAN.md)): **Prepare**
walks the stages with Back and Next; **Edit** (session `dentalEditing`, set only by `openDentalSupports`) is a built
file opened from the deck - one screen on its supports, no steps, ending with Done or Discard changes. The `rim`
detour is **Edit rim** (session `dentalRimCase`): a detected aligner area is shown, not seeded, and drawing by hand
over it is the explicit `dental.rim.drawByHand`.

**Rim is an aligner's Step 1 in Prepare** (round 39, `isRimStep`): Back on the print angle opens it, its own Back goes to
the files (asking first when a drawing of the operator's would be lost), and its one forward key is Next - which keeps
the rim in force when nothing is drawn. Only Edit's rim detour and a denture's rim are a mode with Cancel and Done.

There is **no `type` stage** — this line said there was until 2026-11-19. The appliance kind is
chosen per run on the Drop page, because detection takes the profile as an argument, so asking inside
the flow was always one screen too late (the `DentalStage` comment in `dentalSession.ts` says so).

| Module | Purpose |
|---|---|
| `editingMode.ts` | The dental edit mode's registration: gestures, keys, status lines, locks. Importing it registers the mode and, through `dentalCommands.ts`, its buttons. |
| `dentalSession.ts` | The mode's types only: stages, notices, events, gestures, and the `declare module` blocks that add its session fields, tools and command ids to the shared editor. |
| `dentalReducer.ts` | What each dental session event does to the session (`reduceDental`). Pure. |
| `dentalPredicates.ts` | Which step the flow is on (`area`, `reviewing`, `rim`, `isRimStep`, `editing`, ...), said once for the mode and the buttons. |
| `dentalCommands.ts` | The whole dental button registry. The one place a dental control's label, hint, shortcut and disabled reason are decided. |
| `editing/` | Its tests, by subject — one file per stage (`dentalStep2`, `dentalStep3`, `rimStage`), plus commands, keys, locks, status and the shared `uiFixture.ts`. |
| `stepCount.ts` | **The order of a job's steps**, one list: numbers each step's title ("Print angle · 2 / 4") and orders a deck card's stage marks, so the two never count differently. An aligner has four since round 38, Rim first; a denture two. |
| `stages.ts` | **The flow's stage decisions as plain functions** - the settings a new aligner starts with, what a detected area becomes, what the tilt scan is asked to try, the confirm order, the starting label, the turn-with-re-layout pairing. `useDentalFlow` and the deck's auto-gen pipeline both call these and neither restates one, which is what keeps auto-gen from quietly making different supports from the editor. |
| `flow.ts` | Which stage follows which for a profile, what a stage may do, and what Back out of Step 3 costs. |
| `diagnose.ts` | Turns an engine orientation result into what Step 1 shows. |
| `orientationEvidence.ts` | "Why this angle": the operator-facing evidence from the detection diagnostics. |
| `angleEvidence.ts` | The print-angle scan's evidence, as words and numbers. |
| `printAngle.ts` *(test only)* | The print-angle rules, exercised against the reference. |
| `confirmTilt.ts` | Accepting a scanned print angle, and what that settles. |
| `adjustMemory.ts` | Whether a supports panel's Adjust section is open, for the browser session. Nothing to do with steps: one key per job kind, in `sessionStorage`. |
| `manualArea.ts` | The support-area policy built from a rim when detection found no area. |
| `paintedArea.ts` *(test only)* | Painting and erasing the area, over the policy. |
| `legacyArea.ts` *(test only)* | Reading an area policy saved by an older version. |
| `areaRisk.ts` | Low points that fall outside the support area, for Step 2's list. |
| `supportPreset.ts` | The support settings a profile starts a unit on. |
| `savedPolicy.ts` *(test only)* | The policy as it round-trips through a saved project. |
| `arrange.ts` *(test only)* | Laying several aligners out on the plate without overlap. |
| `step1View.ts` | What Step 1 shows for the current stage and notices. |
| `stepPanelInset.ts` | How far the dock insets the viewport, so the two never overlap. |
| `tuning.ts` *(test only)* | The area's width, position and density, against the profile's limits. |
| `rim/` | Rim define mode — see below. |
| `supports/` | Step 3, Supports: `DentalSupportsStep.tsx` (the aligner's dock; moved from `components/DentalSupports.tsx`) and `useSupportsStep.ts` (OK, Add another, Export STL - moved out of `App.tsx` on 2026-11-30). The blocks inside the dock stay in `components/DentalReviewBlocks.tsx` and `ReviewSummary.tsx` because the denture's supports step uses them too. |
| `area/` | Step 2, Support area: `DentalAreaStep.tsx` (the dock - tools, area sliders, low points, Back / Next) and `useAreaPainting.ts` (one paint or erase stroke, the four tool keys). Moved out of `components/DentalBar.tsx` and `App.tsx` on 2026-11-30 so Step 2 is found in one folder (`docs/STEPS.md`). The area's rules are still the files above (`manualArea.ts`, `areaRisk.ts`, `paintedArea`). |

## `rim/`: drawing a rim by hand

Step 1's detour. The operator places handles on the model, drags them, closes the loop, and Done turns
the drawing into a real `DentalRim` through the engine (`dental_rim_from_points`, engine 61). Complete
and shipped.

**Dentures use it too, since 2026-11-23** (docs/ORIENT-NODES.md section 10, step 10). It is the same tool and dock, but
the seed comes from the engine's detected denture rim, and the line may stay OPEN (a lower denture's U; `rimDoneReason`
accepts two points). Done hands the drawing to `src/denture/steps/orient/useDentureRim.ts` (`useRimDrawing`'s
`dentureDone`), which stores it as the unit's `dentureRim`; it replaces the detected rim in every denture job.

**Two things changed on 2026-11-09 and the rest of this section assumes them.** It is no longer only
for shapes with no findable rim: **a DETECTED rim can be redrawn**, seeded from detection's own loop
(`seedFromDetected.ts`). And there is **one tool, not two** - the target under the press decides
(`rimTarget.ts`), so creating a rim and correcting one are the same interaction.

The geometry of the loop itself is **not here** — it is `src/core/surfacePath/` (anchors, segments,
the centripetal curve through them in `spline.ts`, resampling, validation, the plane fit), which knows
nothing about teeth and is reused by anything that draws on a surface. This folder is only the dental
reading of it.

| Module | Purpose |
|---|---|
| `DentalRimStep.tsx` | The mode's dock: the readouts, Delete point, Clear, Cancel and Done. No tool switch - there is one tool. Holds no wording of its own. |
| `rimTarget.ts` | **What a press MEANS**, and the whole grammar of the one tool: handle, line, close, append or nothing. Pure, so the rules are tested without a browser. `rimTapAt` is the same question for the click a release fires, which must not be read as a tap when the pointer travelled. |
| `seedFromDetected.ts` | A detected rim turned back into draggable handles: one every 12 mm of arc and one wherever the rim turns 45 degrees, capped at 48. A REPLACEMENT for the detected rim, not a lossless edit - the axis comes back about 5.6 degrees different - and the command says so. |
| `rimStepText.ts` | The mode's sentences: what is wrong with the loop, and why Done is off. |
| `rimDraftGeometry.ts` | Where the drawing sits for the viewport: the lift off the surface, the drawn line, and the two reach tests (pick up an anchor, close the loop). Pure. The line is the CURVE, sampled by the same `spanCurve` a press is measured against - drawn as chords it disagreed with the pick by over a millimetre at the seeded spacing, and a press on the visible line did nothing. |
| `meshChain.ts` | The engine's `surface_path` as a chain finder for the rim: the rim's own preference numbers (edge discount, crease angle, 2 mm snap) and the detour guard (a chain past 3x the straight distance + 2 mm keeps the spline). |
| `snapLoop.ts` | **Snap rim**: the whole loop nearest a click as handles - the nearest closed loop of the DETECTED area first (`snapToLoops`), the mesh's own edge loop (`edge_loop_near`) only without one; no loop under 10 mm round. Why that order: real scans are closed shells whose creases almost never close (`scripts/perf/snapLoopProbe.ts`, 1 rim in 324 clicks). |
| `rimLines.ts` | **A rim of several lines** - closed loops and open lines, each with a role (outer / hole / open) written when the line is made or closed and never re-derived, so deleting the outer promotes no hole. Every edit returns the whole list (one scene command, one undo); the active line is hook state (`clampActive`). Pure, tested; NOT wired yet - the scene still stores one path (plan 7a). |
| `contourLoop.ts` | An outline drawn as loose segments, ordered into loops (exact-position joins). Test support until Snap rim became its caller. |
| `useRimDrawing.ts` | What the mode DOES: place an anchor, store a drag, Snap rim when armed, Done, and the dock's own keys (`onRimCommand`: Snap rim, Close loop, Delete point, Clear, Done - moved out of `App.tsx`'s switch on 2026-11-30, round 17). The edits are scene commands, so the app history undoes them (a snap is one); Done builds the rim and hands Step 1 back. |
| `drawnRim.ts` | The drawn loop becoming a real `DentalRim`: resample along the surface, then `dental_rim_from_points` (engine 61) for the plane, the side and the 96×96 visibility mask. Our own refusals are answered here, in our own words, before the engine is troubled. |

The viewport half is `src/components/viewport/RimDraftLayer.tsx` (it draws the anchors and the line)
and the pointer handling in `UnitObject.tsx`; Babylon's is `babylon/rimLayer.ts` and `babylon/rimDraw.ts`. Both get
their on-mesh span sampler from `viewport/rimSpans.ts` and hand the SAME one to the line and the pick (2026-11-29). The drawing itself is scene state — `rimDraft` on the
unit, set by the `rim/set` and `rim/clear` commands in `src/state/project.ts` — so the app's ordinary
history undoes each edit, and one drag is one entry.

Design notes: `docs/design.md#2026-11-05-rim-define-mode` and
`docs/design.md#2026-11-05-back-out-one-level`.

## More files in this folder

| File | Job |
|---|---|
| `sideAnchors.ts` | where the six named sides of an oriented part sit, for a label beside each (`../../docs/WORKBENCH-TABS-PLAN.md`) |
| `rim/` | rim define mode, Step 1's detour for drawing the rim by hand. Own map: [`rim/README.md`](rim/README.md) |
