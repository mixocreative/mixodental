# Rim define mode (`src/dental/rim`)

## Overview

The dental reading of the generic surface-path drawing in `src/core/surfacePath/`: a rim (the closed loop that bounds an
aligner's opening) as handles on the mesh. It owns what a press means (`rimTarget.ts`), the pure geometry the viewport
draws and picks with (`rimDraftGeometry.ts`), turning a detected rim or a snapped loop into handles (`seedFromDetected.ts`,
`snapLoop.ts`), turning the drawing back into an engine `DentalRim` (`drawnRim.ts`), the dock (`DentalRimStep.tsx`), the
mode's sentences (`rimStepText.ts`) and the hook that applies edits and Done (`useRimDrawing.ts`). It is Step 1 of an
aligner in Prepare (round 39) and a Cancel/Done mode in Edit and for dentures. The drawing is scene state (`unit.rimDraft`,
commands `rim/set` / `rim/clear` in `src/state/project.ts`), never session state.
Legacy input read (not modified): [`README.md`](./README.md) (same folder in the repo).

## Interface

- `useRimDrawing(deps)` -> `{ onRimPoint, onRimPath, onRimSelect, onRimCommand }` (`useRimDrawing.ts:31`); `RimCommandId` =
  `dental.rim.snap|close|clear|deletePoint|done` (`useRimDrawing.ts:257`). Guard: every handler checks `drawing()` = mode `dental` and stage `rim` (`:59`).
- `rimTargetAt(path, point, ...)` / `rimTapAt(path, point, travelPx, spans?, snap?)` -> `RimTarget` = `handle | insert | close | append | none | snap` (`rimTarget.ts:29,91,134`). Constants `RIM_LINE_REACH_MM = 1`, `RIM_INSERT_CLEAR_MM = 2` (`:49,62`).
- `drawnRim(session, mesh, path, profile, flip?, positions?)` -> `DrawnRimOutcome` = `rim | unusable | refused | empty` (`drawnRim.ts:59,105`); `RIM_SAMPLE_SPACING_MM = 0.5` (`:32`); `projectOntoMesh` (`:81`).
- `seedRimDraft(rim, spacing=12, turn=45, closed)` and `seedDentureRimDraft(lines, normal)` (`seedFromDetected.ts:161,178`); bounds `SEED_MIN_ANCHORS = 3`, `SEED_MAX_ANCHORS = 48` (`:66-67`).
- `snapToLoops(loops, point, normal)` (detected area first) and `snapLoop(session, model, positions, point, normal)` (engine `edge_loop_near`) -> `SnapOutcome` (`snapLoop.ts:74,88`); `SNAP_MIN_PERIMETER_MM = 10` (`:43`).
- `meshChain(session, model, positions)` -> `ChainFinder`; `RIM_PATH_PREFERENCE`, `DETOUR_RATIO = 3`, `DETOUR_SLACK_MM = 2` (`meshChain.ts:17-19,26`).
- `rimDraftGeometry.ts`: `anchorCentres`, `linePositions(path, lift, onMesh?)`, `nearestAnchor`, `grabAnchor`, `closesLoop`, `RIM_ANCHOR_RADIUS_MM`, `RIM_GRAB_REACH_MM`, `RIM_DRAFT_LIFT_MM`.
- `rimStepText.ts`: `rimProblemText`, `rimDoneReason`, `rimDeleteReason`, `rimBadgeText`, `rimNowText`, `rimLoopText` (return i18n keys).
- `detectAgain.ts`: `compareDetectedRim(current, found, tol=0.01)` -> `'same'|'different'|'none'`, `rimCheckText` (`:20,33`).
- `contourLoop.ts`: `contourLoops(segments)`, `longestClosedLoop`. `rimLines.ts`: multi-line rim model (`RimLines`, `addLine`, `setLine`, `removeLine`, `setRole`, `clampActive`, `linesProblem`).
- `DentalRimStep.tsx`: the dock component (holds no wording of its own; text from `rimStepText.ts`).

## Invariants

- One tool: the target under the press decides the act (`rimTarget.ts:29-41`); a press that lands something picks it up in the same press. A click that travelled is not a tap (`rimTapAt`, `:134`).
- A detected rim is a REPLACEMENT, not a lossless edit: `seedRimDraft` caps handles at 48 and relaxes spacing x1.5 on overflow instead of thinning (`seedFromDetected.ts:161-170`).
- A loop shorter than 10 mm perimeter, or under 3 points, is refused as `edge-not-a-loop` on both snap paths (`snapLoop.ts:63-66`, the shared `seeded()`).
- A drawn rim is built by the engine, never in TS (`dental_rim_from_points`, `drawnRim.ts:123`): the visibility mask has a single source of truth in Rust.
- Done always writes a `legacy`/`manual-area` policy via `manualAreaPolicy(rim, false, profile, unit.dental?.stamps ?? [])` so paint survives a redraw (`useRimDrawing.ts:202`), together with `presetCommands` (`:200`) so a hand-drawn rim gets the same Step 3 numbers/recipe as a detected one.
- Selection (`dentalRimSelected`) and Snap-armed (`dentalRimSnap`) are session state; the pick is cleared on Clear (`useRimDrawing.ts:247`) because it is an index.
- Both viewports share one span sampler for the drawn line and the press measure (`viewport/rimSpans.ts`, per README); this folder only supplies the pure half.

## Side Effects

- `useRimDrawing` dispatches scene commands `rim/set`, `rim/clear`, `batch` (Done: presets + `dental/set`), and session events `setDentalRimSnap`, `setDentalRimSelected`, `dentalRimDefined`, `backDental`, plus `setStatus(...)` lines (`useRimDrawing.ts:96-247`).
- `drawnRim` / `snapLoop` call engine session methods (`dental_rim_from_points`, `surface_path`, `edge_loop_near`); `useRimDrawing` opens `withDentalMesh` (`:3`).
- Dentures: Done delegates to `dentureDone.done(unit, path)` (`useRimDrawing.ts:183`) which stores `dentureRim` instead of an aligner policy.
- No module-level mutable state in this folder.

## Cross-Module Interactions

- Depends on: `src/core/surfacePath/*` (path, spanSampler, resample, validate) - geometry of the loop; `../stages` (`presetCommands`); `../manualArea` (`manualAreaPolicy`); `@mixo-geocore/host/dental/dentalEngine` (`withDentalMesh`, `rimOf`); `../../components/viewport/faceMaskOverlay` (`faceMaskContourSegments`, for snap loops); `../../recipes/supportRecipe`.
- Used by: `src/App.tsx` (`useRimDrawing`, `seedRimDraft`, `compareDetectedRim`/`rimCheckText`); `src/denture/steps/orient/useDentureRim.ts` (`seedDentureRimDraft`); `../dentalCommands.ts` (`rimDeleteReason`, `rimDoneReason`); viewport layers `src/components/viewport/RimDraftLayer.tsx` and babylon `rimDraw.ts`/`rimLayer.ts` (`rimTarget`, `rimDraftGeometry`).
- Shared state / events: scene `rimDraft` on the unit; session `dentalRimSelected`, `dentalRimSnap`, `dentalRimCase`, `dentalStage === 'rim'`; commands `dental.rim.*` (see [`../EGM.md`](../EGM.md)).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| One tool, target decides act | IMPLEMENTED | `rimTarget.ts:29-41,91` |
| Snap tries detected loops before mesh edge loop | INTENDED (ordering is in the caller) | `snapLoop.ts:70-74`; caller `useRimDrawing.ts:85` (`unit.dental ?? areaPreview?.(unitId)`) |
| Min loop 10 mm | IMPLEMENTED | `snapLoop.ts:43,63-66` |
| Done keeps painted stamps | IMPLEMENTED | `useRimDrawing.ts:202` |
| `rimLines.ts` is NOT wired (scene still stores one path) | IMPLEMENTED (no non-test importer) | grep `rimLines'` finds only tests |
| `contourLoop.ts` "test support until Snap rim became its caller" | IMPLEMENTED (now imported by hook) | `useRimDrawing.ts:17` |
| Detour guard: a chain over 3x straight +2 mm keeps the spline | INTENDED (comment) | `meshChain.ts:11-13,18-19`; enforcement is in `meshChain()` body, unread beyond line 26 |
| `rimDoneReason` order: finish loop, fix it, then engine refusal | INTENDED | `rimStepText.ts:22-26` |
| The 5.6 degree axis difference of a seeded rim | ASSUMED (measured once on the reference aligner, not guarded) | `../dentalCommands.ts` `dental.rim.enter` comment; `docs/handoff-records.md` |
| Drawn rim on a detected area leaves an area of none until painted | INTENDED (measured claim, test is `.real`, skipped without `samples/`) | `seedFromContour.real.test.ts`, `../dentalCommands.ts:345-349` |

## Open Questions

- `useRimDrawing` reads `unit.dental ?? areaPreview` for Snap but Done always writes a manual-area policy with `detectedArea=false`; if a project is saved with a detected two-contour policy and the operator Done-s a redraw, the old region is replaced wholesale. Is that confirmed to the operator beyond the Draw-by-hand cost line?
- `rimLines.ts` (multi-line rims) has no consumer; is it kept as plan 7a groundwork or dead code (README says "not wired yet")?

## Verification

- Run: `npx vitest run src/dental/rim` (`seedFromContour.real.test.ts` skips without `samples/`); wider: `npm test`.
