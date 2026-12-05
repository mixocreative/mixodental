# Surface path (`src/core/surfacePath`)

## Overview
Pure geometry for a run of anchor points the operator places ON a model's surface, open or closed (today: the hand-drawn
dental rim). It owns the immutable path type and its edits, the best-fit plane of a closed loop, the reasons a loop is
unusable, the curve between anchors, and the resampling that puts that curve back on the mesh. It knows no aligner, three.js
or React; the mesh-dependent parts (projection onto the surface, the engine's on-mesh path) are passed IN as functions.
Part of `src/core`, so it is scanned by `../imports.test.ts` for portability.

## Interface
- `path.ts`: `SurfaceAnchor {position, normal}` (`path.ts:16`), `SurfacePath {anchors, closed}` (`:24`), `MIN_OPEN_ANCHORS=2`,
  `MIN_CLOSED_ANCHORS=3` (`:30-31`), `emptyPath`, `hasAnchor`, `segments(path)` (`:43`, the ONE place "closed" decides the
  segment list), and edits `appendAnchor`, `insertAnchor`, `moveAnchor`, `removeAnchor`, `closePath`, `openPath`
  (`:52-95`). Each returns a NEW path, or `undefined` when the edit is refused.
- `frame.ts`: `PathFrame`, `pathFrame(path)` (`:104`, closed paths only), `pathCentroid`, `pathLength`, `toPlane`,
  `anchorsInPlane`, `facingNormal(frame, facing)` (`:138`), `MIN_PLANE_SPAN_RATIO` (`:24`).
- `validate.ts`: `SurfacePathProblem` = `TOO_FEW_POINTS | COLLINEAR | DEGENERATE_AREA | SELF_INTERSECTING` (`:14-18`),
  `MIN_SHAPE_RATIO=0.002` (`:25`), `selfIntersects`, `pathProblems(path)` (`:74`), `pathUsable` (`:94`).
- `spline.ts`: `centripetalPoint`, `neighbourIndexes`, `spanCurve(path, from, to, samples=SPAN_SAMPLES)`, `SPAN_SAMPLES=12` (`:57`).
- `spanSampler.ts`: `SpanSampler`, `splineSpans`, `ChainFinder`, `chainSpans(find)` (`:39`), `resamplePolyline`.
- `resample.ts`: `ProjectToSurface`, `ResampledPath`, `resamplePath(path, spacingMm, project, maxPerSegment=512)` (`:49`),
  `pathPointArray` (`:100`, flat `Float32Array` for the engine's rim calls).

## Invariants
- Every edit is non-mutating, so one edit is one undo step in the scene (`path.ts` header; reducer `rim/set` in `../../state/project.ts:404`).
- A closed path never has fewer than 3 anchors and an open one never fewer than 2: `removeAnchor` refuses rather than silently opening the loop (`path.ts:77-86`); `cloneSurfacePath` re-checks on load (`../../state/sceneNormalize.ts:326-334`).
- `pathFrame` is undefined for open or collinear paths and is fitted from the two furthest anchors plus the one furthest from their line, NOT Newell's method, so a self-crossing loop still has a plane (`frame.ts:11-16`, `validate.ts:79-83`).
- `pathProblems` on an OPEN path only checks the anchor count; self-intersection and area are closed-path rules (`validate.ts:74-78`).
- Anchors are kept exactly: resampling never re-projects an anchor and a failed projection keeps the straight-line sample (`resample.ts:61-62`, `:90`); `projected / samples` tells the caller how much is really on the model.
- ONE sampler must be shared by the drawn line, the press test and Done (`spanSampler.ts:16-19`); mixing `splineSpans` and `chainSpans` makes a visible line unpressable.
- Output of `chainSpans` has the anchors as exact first/last points and falls back to `spanCurve` per span when the engine refuses (`spanSampler.ts:50-52`).

## Side Effects
- None on the scene. `chainSpans` holds a closure-local `Map` cache keyed by the two anchor positions, cleared whole at 512 entries (`spanSampler.ts:32,46`).
- Calls the injected `find`/`project` callbacks, which in the app reach the engine (`GeometrySession.surface_path`) or the viewport pick.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/core/vec3` (`Vector`, `add`, `scale`, `cross`, `dot`, `distance`, `normalize`) in `frame.ts`, `resample.ts`, `spline.ts`, `path.ts`.
- Used by: `../../state/project.ts`, `../../state/sceneNormalize.ts` (types + `cloneSurfacePath`), `../../App.tsx`, `src/components/viewport/RimDraftLayer.tsx`, `rimSpans.ts`, `UnitObject.tsx`, `babylon/rimDraw.ts`, `babylon/rimLayer.ts` (draw and pick), the dental rim modules under `src/dental/rim`.
- Shared state / events: none; `rim/set` and `rim/clear` scene commands carry a `SurfacePath` (`../../state/project.ts:208-209`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Closed-loop minimum of 3 anchors enforced at edit time and at load | IMPLEMENTED | `path.ts:77-95`, `sceneNormalize.ts:333` |
| Self-intersection is tested on anchor segments, not the resampled curve | IMPLEMENTED | `validate.ts:47-52` |
| Drawn line, press test and Done use the same sampler | INTENDED | `spanSampler.ts:16-19`; enforcement is by caller discipline, no test seen here |
| `chainSpans` cache never serves a span from a different mesh | ASSUMED | cache key is anchor positions only (`spanSampler.ts:44`); a sampler must be built per mesh by its caller |
| Centripetal curve stays within the tolerances quoted (45 um / 31 um) | INTENDED | numbers in `spline.ts` header comment, not re-derived |
| `SPAN_SAMPLES=12` keeps press reach (1 mm) valid | INTENDED | `spline.ts:44-57` cites `RIM_LINE_REACH_MM` in a module outside this partition |

## Open Questions
- Who guarantees one sampler instance per mesh for `chainSpans`? (cache key ignores mesh identity)
- `resamplePath` walks `spanCurve`'s centripetal math itself instead of calling a `SpanSampler`; is that a second sampler (the trap in `spanSampler.ts:16`) or a different job?

## Verification
- Run: `npx vitest run src/core/surfacePath` (and `npx vitest run src/core/imports.test.ts` for the portability scan)
