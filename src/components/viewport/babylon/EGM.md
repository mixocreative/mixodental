# Babylon view layers (`src/components/viewport/babylon`)

## Overview

27 source files (plus tests and the human `README.md`, which is legacy input and is not modified) that
adapt renderer-free rules to Babylon.js. Exactly one importer outside the folder:
`src/components/BabylonObjectViewport.tsx` (imports at `:12-44`, calls `attach*` / `draw*` / `create*` in its effects).
A file here draws one layer or handles one pointer gesture; what a gesture MEANS lives in geocore
(`@mixo-geocore/editing/*`) or in `src/supports/tipMove.ts` / `src/dental/rim/rimTarget.ts`, so the two renderers
(three.js `UnitObject.tsx`, Babylon here) share decisions rather than match them. Pattern: `attach*(…) => detach()`
for pointer wiring, `draw*(scene, input) => dispose()` for layers; the caller collects the disposers.

## Interface

- Scene shell: `createViewportScene(canvas): ViewportScene` (`viewportScene.ts:36`), `applySceneColours(scene, colours)` (`:146`).
  Sets `scene.useRightHandedSystem = true` (`:42`) and `camera.inertia = camera.panningInertia = 0` (`:68-69`).
- Camera: `attachOrbit(camera, canvas)` (`orbit.ts:41`), `attachDolly` (`:77`), `panningSensibilityFor` (`:46`),
  `angularSensibilityFor` (`:52`), `zoomedRadius` (`:57`); `attachCameraViews(scene, input): CameraViews` (`cameraViews.ts:48`).
- Pointer adapters: `attachEditClicks` (`editClicks.ts:69`), `attachRimDraw` (`rimDraw.ts:64`), `attachTipMove` (`tipMove.ts:58`),
  `attachSurfaceBrush` (`paintStroke.ts:65`), `attachEditPreview` (`editPreview.ts:73`), `attachTransformGizmo` (`transformGizmo.ts:38`).
- Picking: `createSurfacePointer(options): SurfacePointer` (`surfacePointer.ts:85`; types `SurfaceHit`/`SurfaceCandidate` `:34-50`),
  `createBrushBodies(input)` (`brushBodies.ts:57`), `brushClip` / `eyeIn` (`:31,36`), `handleFor` / `releaseHandle` (`sessionHandles.ts:21,35`).
- Layers: `drawSupportBodies` (`supportBodies.ts:43`), `drawTipMarkers` (`tipMarkers.ts:42`), `createSelectionColours` (`selectionColours.ts:29`),
  `drawSurfaceStamps` + `filledTriangles` (`surfaceStamps.ts:75,57`), `drawDentalFace` / `drawDentalRegionLines` (`dentalArea.ts:47,113`),
  `drawDentalRisks` / `drawDentalRim` (`dentalMarks.ts:65,133`), `drawRimDraft` (`rimLayer.ts:54`), `drawFaceTint` (`faceTint.ts:36`),
  `drawProblemMarks` / `drawDebugLayers` (`checkMarks.ts:38,79`), `drawPrintAngle` (`printAngle.ts:37`), `drawPlateOutline` / `drawAddFlash` (`sceneMarks.ts:16,47`),
  `bubblePointsFor` (`bubblePoints.ts:31`).
- DOM overlay: `AnchoredDom` (`AnchoredDom.tsx:43`), `createDomAnchors(scene, port)` (`domAnchor.ts:29`).
- Colour: `srgbToLinear`, `linearRgb`, `linearColour3` (`linearColour.ts:27,32,44`).

## Invariants

- Frame rule: `port.pick` works in the PICKED UNIT'S local frame; `createSurfacePointer` converts the world ray per unit and returns both
  unit-local (`point`, `normal`) and `world` (`surfacePointer.ts:11-22` header, `:25-50`). No other layer may convert for itself.
- Scene is right-handed (`viewportScene.ts:42`), so core, three.js and the Rust engine share one frame; nothing is mirrored in Z.
- Picks go through the engine session via `handleFor` (`sessionHandles.ts:21`), never `scene.pick`; one handle per `TriangleMesh` object (WeakMap `:19`), released by `releaseHandle`.
- A click is only a click when travel <= `CLICK_TOLERANCE` (`editClicks.ts:146`); modes that own the click return early via `modeOwnsClick` (`editClicks.ts:93`).
- A drag's endings come from `../dragSession.ts` `beginDrag` (`rimDraw.ts:114`, `tipMove.ts`), listening on `window`; drop rays use client coordinates, not `offsetX` (`tipMove.ts` header).
- A tip drop must land on the tip's own unit's model, skipping units in front (`tipMove.ts` header; filter loop in the file).
- Brush stroke uses geocore `createStroke` + `zoneFill` (`paintStroke.ts:90,95`), and the press itself lays a stamp.
- Camera numbers equal drei OrbitControls (turn `2*PI*dx/clientHeight`, pan `2*d*tan(fov/2)/h`, zoom x0.95, wheel handled by hand), `orbit.ts:1-30`; ctrl-panning off (`:38`).
- Every `draw*`/`attach*` returns a disposer that frees what it created (scene meshes, listeners).
- Colours convert sRGB to linear (`linearColour.ts`), not Babylon's 2.2 power curve.

## Side Effects

- Creates a Babylon `Engine`/`Scene`, lights, grid floor (`viewportScene.ts:36+`); disposed by the returned `dispose`.
- Adds canvas listeners (`pointerdown/move/up`, `wheel` with `passive:false`, `orbit.ts:108`) and window listeners during drags.
- Loads meshes into the shared Rust session (`sharedSession().load_mesh`, `sessionHandles.ts:~27`) and releases them (`release_mesh`, `:40`).
- Detaches/attaches the camera control during gestures (`attachOrbit` is the single give-back path).
- Runs worker-side hit tests indirectly (via the port); mutates scene graph meshes, materials, thin instances.
- Calls back into the host: edit commands, rim path, tip move, stamps (`onRimPath`, strokes) through props passed in by the parent view.

## Cross-Module Interactions

- Depends on: `../babylonViewportPort.ts` (`createBabylonViewportPort`, used by `surfacePointer.ts`) and `../babylonTransform.ts` (`babylonPlacement`).
- Depends on: `../dragSession.ts`, `../clickOwner.ts`, `../sceneColours.ts` (`ViewportColours` type), `../tipMarkSplit.ts` (via the parent view).
- Depends on: geocore `@mixo-geocore/editing/{pick,gesture,stroke,surfaceBrush,ViewportPort,screenBrush}` and `@mixo-geocore/host/{core,supports,workers/geometryClient}` (vendored `vendor/mixo-geocore`).
- Depends on: `src/supports/tipMove.ts` (`movePress`, `moveRelease`), `src/dental/rim/rimTarget.ts` (`rimTapAt`, `rimTargetAt`), `src/core/surfacePath/*`.
- Used by: `src/components/BabylonObjectViewport.tsx` only (`../../BabylonObjectViewport.tsx:12-44`).
- Shared state / events: module-level `WeakMap` of session handles (`sessionHandles.ts:19`); the Rust geometry session (`sharedSession`); no reducer actions are dispatched here.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Only `BabylonObjectViewport.tsx` imports this folder | IMPLEMENTED | `grep` of `src/`: only `BabylonObjectViewport.tsx` and `viewportPort.test.ts` import babylon modules; `README.md` "one importer" |
| Folder README says "Thirty-one files" | DIVERGES | folder has 27 source files + README (28 entries listed) |
| Right-handed scene | IMPLEMENTED | `viewportScene.ts:42` |
| No inertia, for deterministic clicks | IMPLEMENTED | `viewportScene.ts:68-69` |
| Gesture rules are never re-implemented here | INTENDED | READMEs; `editClicks.ts`, `tipMove.ts`, `rimDraw.ts` call shared deciders (imports above); no guard test stops a new `if` |
| `supportFrame.test.ts` forbids drawing supports at `generationTransform` | INTENDED | README table; test file exists, contents not read |
| `linearColour.ts` used by eight files, nothing outside | ASSUMED | README claim; not counted here |
| Orbit numbers match drei | INTENDED | `orbit.test.ts` named in README; formulas in `orbit.ts:46-57` |
| Brush matrix order (`world*view*projection`) correct | INTENDED | `brushBodies.test.ts` (README); `brushClip` at `brushBodies.ts:31` |

## Open Questions

- No automated check enforces "no gesture-meaning `if` in this folder"; the seam is held by convention and review.
- Brush strokes cannot be discarded (geocore `createStroke` has one `onEnd`), so they do not use `beginDrag`; tracked as debt in `../README.md`.
- `AnchoredDom` / `domAnchor.ts` re-render cost per frame is unmeasured.

## Verification

- Run: `npx vitest run src/components/viewport/babylon`
- Full gate: `npm run vendor:check && npm test && npm run screens && npm run build && npm run perf:check && npm run walk` (see repo `CLAUDE.md`); Babylon walk: `npm run walk -- --renderer=babylon`.
