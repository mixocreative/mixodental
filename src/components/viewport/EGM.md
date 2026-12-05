# The 3D view (`src/components/viewport`)

## Overview

The folder that knows a renderer. It holds the three.js (react-three-fiber) layers (`UnitObject.tsx`, `supportLayers.tsx`,
`dentalLayers.tsx`, `cameras.tsx`, ...), the renderer-free rules both views share (`enginePick.ts`, `clickOwner.ts`, `toolSurface.ts`,
`tipMarkSplit.ts`, `dragSession.ts`, `useBrushOverlay.ts`), the two `ViewportPort` implementations (`viewportPort.ts` three.js,
`babylonViewportPort.ts` Babylon), the deck's offscreen thumbnail rig (`deckRig.ts`, `drawThumbnail.ts`, `liveCardView.ts`), and the
Babylon layers in [`./babylon/EGM.md`](./babylon/EGM.md). Two renderers coexist during an owner-decided migration to Babylon (2026-11-16);
the shared test `viewportPort.test.ts` holds both ports to identical answers. The human `README.md` here is legacy input and is unchanged.

## Interface

- Props contract: `ObjectViewportProps` (`types.ts:21`), `GizmoMode` (`:19`), `ViewRequest` (`:129`). Both views take the same props.
- Ports (the D22 seam, `@mixo-geocore/editing/ViewportPort`): `createThreeViewportPort` (`viewportPort.ts:32`), `createBabylonViewportPort` (`babylonViewportPort.ts:60`),
  `BabylonCameraView` (`:38`), `enginePick(options, handle, ray)` (`enginePick.ts:38`, shared decode and winding rule), `DEFAULT_SIDE = 2` (`:26`).
- Shared rules: `modeOwnsClick(kind)` (`clickOwner.ts:24`), `toolActsOnSurface` / `pointerOnTool` (`toolSurface.ts:33,45`),
  `splitTipMarks` / `TIP_SCALE` (`tipMarkSplit.ts:38,47`), `canvasCursor`, `ZONE_OPACITY`, `SEE_THROUGH` (`style.ts:37,6,8`),
  `beginDrag(endings, target)` -> `end()` (`dragSession.ts:65`; `DragEndings` `:25`).
- Drag over (renderer-free): `useBrushOverlay(options)` (`useBrushOverlay.ts:88`); three.js wrapper `useScreenBrush` (`useScreenBrush.ts:106`); Babylon wrapper is `babylon/brushBodies.ts`.
- three.js layers: `UnitObject` (`UnitObject.tsx:73`), `SupportBodies`, `EditPreview`, `SurfaceStampLayer`, `ZoneLayer`, `ProblemMarkers`, `useDoomed`, `useSelectionColors` (`supportLayers.tsx`),
  `DentalStampLayer`/`DentalPaintLayer`/`DentalFaceLayer`/`DentalRegionLines`/`DentalRiskLayer`/`DentalRimOutline`/`DentalTipMarkers` (`dentalLayers.tsx`),
  `ViewCamera`/`PlateSide`/`FocusCamera` (`cameras.tsx:14,58,70`), `PlateOutline`, `PrintAngleMark`, `RimDraftLayer`, `UnresolvedBubbles`, `AddFlash`, `SideLabel`, `DebugLayerMeshes`, `FaceTintLayer`, `CirclePreview`.
- Frame/placement helpers: `babylonPlacement`, `rotationQuaternion`, `eulerFromQuaternion`, `transformFromMesh` (`babylonTransform.ts:16-57`); `toGeometry`/`useGeometry` (`geometry.ts:5,18`); `sessionHandle` (`sessionMesh.ts:13`); `rustRaycast` (`rustRaycast.ts:17`).
- Colour/material: `viewportColours`, `useViewportColours`, `usePreviewColours` (`sceneColours.ts:35,40,46`), gizmo restyle (`gizmoStyle.ts:174-242`), `tipMarkerMaterials`/`ringMaterial` (`warmMaterials.ts:28,38`).
- Deck rig: `deckRig()` (`deckRig.ts:117`), `sizeRig`, `onRigReset`; `drawThumbnail` (`drawThumbnail.ts:58`); `openLiveCard`/`turnLiveCard`/`closeLiveCard` (`liveCardView.ts:77,103,110`).
- Child: [`./babylon/EGM.md`](./babylon/EGM.md).

## Invariants

- `pick` is answered by the Rust engine session in the PICKED UNIT'S local frame for both ports (`enginePick.ts:38`; `babylonViewportPort.ts:9-22`), so a world ray must be converted per unit by the caller.
- Triangle normal = (c-b) x (a-b), the winding rendered and exported; flipping operands turns normals inside out (`enginePick.ts` comment before `n`).
- `modeOwnsClick` is true only for `dental-rim` and `dental-area` (`clickOwner.ts:24-26`); both views ask it before running Support Edit click rules (`UnitObject.tsx:243`, `babylon/editClicks.ts:93`).
- `beginDrag`: `unlock` runs exactly once on release, cancel, or `end()`; `end()` calls neither release nor cancel; Escape is a CAPTURE keydown listener, `pointerup` stays bubble (`dragSession.ts:65-126`).
- Cancel never commits (pointercancel, blur, Escape) (`dragSession.ts:35-47`); brushes are excluded because their stroke always commits.
- Support bodies are drawn at `unit.transform`, with geometry unit-local; `generationTransform` is data, not a draw position (README; `supportFrame.test.ts`).
- Colours come from CSS tokens through `sceneColours.ts`, never hex literals in this folder (README rule 2; `src/ui/noColourLiterals.test.ts` is the guard).
- GPU geometry is freed by its creator: `useGeometry` (`geometry.ts:18`), `deckRig` owns the single WebGL renderer, its canvas never enters the DOM (`deckRig.ts:27`).
- Materials for pointer-flicker overlays are created once (`warmMaterials.ts:20-38`).
- Every interactive element carries a stable `data-ui` name (README rule 4).

## Side Effects

- Creates and disposes WebGL contexts (r3f `<Canvas>` in `ObjectViewport`; one shared offscreen renderer in `deckRig.ts:117`, reset hook `onRigReset`).
- Loads meshes into the shared Rust geometry session (`sessionMesh.ts:13`, release on geometry dispose) and calls `pick`/hit tests on it (`rustRaycast.ts`).
- Adds `window` pointer/blur/keydown listeners during a drag (`dragSession.ts:126`); adds canvas listeners in brush hooks (`useBrushOverlay.ts`).
- Appends a DOM circle element beside the canvas for Drag over (`useBrushOverlay.ts` header).
- Reads CSS custom properties from the document (`sceneColours.ts`, `gizmoStyle.ts` `tokenCss`).
- Starts engine work for overlays: `warmZoneOverlay` (`overlayMesh.ts:47`) refines a mesh in the background.
- Calls prop callbacks that dispatch scene commands (add/remove/move tip, rim path, stamps) from `UnitObject`.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/*` (pick, gesture, stroke, screenBrush, dragOver, hoverProbe, brushScheduler, ViewportPort) and `@mixo-geocore/host/*` (core meshes, supports, `workers/geometryClient`), vendored `vendor/mixo-geocore`.
- Depends on: `src/state/project` (`PrintScene`, `PrintUnit`), `src/supports/tipMove.ts` (`movePress`/`moveRelease`, used `UnitObject.tsx:26`), `src/dental/rim/rimTarget.ts` (`rimTapAt`, `rimTargetAt`, `UnitObject.tsx:34`), `src/dental/*` (policy, sideAnchors, areaRisk, orientationEvidence), `src/core/surfacePath`.
- Used by: `src/components/ObjectViewport.tsx` (three.js view root), `src/components/BabylonObjectViewport.tsx` (Babylon view root), `src/items/useThumbnails.ts` (`deckRig`, `drawThumbnail`), `src/items/CardShot.tsx` (`liveCardView`), `src/App.tsx` (`CirclePreview`, `types`), `src/dental/rim/useRimDrawing.ts` (`faceMaskOverlay`), `src/denture/useDentureJob.ts` and `src/denture/steps/orient/useDentureOrient.ts` (`types`).
- Shared state / events: `ObjectViewportProps` (read-only props from `App.tsx`); module-level deck rig and its reset listeners (`deckRig.ts:51`); the geometry session; callbacks such as `onTipMove`, `onRimPath` are the only write path back (no direct reducer access).
- Renderer choice: `App.tsx:193` `const Viewport = readRenderer() === 'babylon' ? BabylonObjectViewport : ObjectViewport` at module load; `src/ui/renderer.ts` reads the URL.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Renderer is picked once at module load, not remembered | IMPLEMENTED | `App.tsx:193` |
| "Nothing outside this folder imports three.js" (README rule 1) | DIVERGES | `src/threeBoundary.test.ts` allows three across all of `src/components/` (`VIEW_LAYER`), plus `src/state/import.ts` as a listed exception; `ObjectViewport.tsx` and other component files import three |
| "Every one of the 40 `ObjectViewportProps` is wired" | DIVERGES (count) | `types.ts` interface has 41 fields by a simple line count; wiring itself is INTENDED, unverified here |
| `npm run walk -- --renderer=babylon` runs "the same 186 checks" | DIVERGES | `scripts/walk.mjs:6046` `EXPECTED_CHECKS = 235` |
| Babylon view still lacks the two see-through overlays (header of `BabylonObjectViewport.tsx:74`) | DIVERGES | `BabylonObjectViewport.tsx:21,24` import `drawSupportBodies` and `splitTipMarks`; README says both drawn |
| Both ports give identical answers | INTENDED | `viewportPort.test.ts` (existence only; cases not read) |
| Drag-ending rules shared by tip and rim drags in both views | IMPLEMENTED | `beginDrag` used at `UnitObject.tsx:272,453`, `babylon/rimDraw.ts:114`, `babylon/tipMove.ts:8` |
| Brushes bypass `beginDrag` because strokes cannot be discarded | IMPLEMENTED (as stated gap) | `dragSession.ts:19-21`; no `beginDrag` in `useScreenBrush.ts` / `paintStroke.ts` |
| `UnitObject.tsx` is "still past 700 lines" | IMPLEMENTED | 759 lines |
| three.js leaves "when the last layer is Babylon" | INTENDED | README; no date or gate |
| Both renderers draw the landing ring while a tip is dragged | DIVERGES | the Babylon README says it still "owes" the ring; three.js draws it (`UnitObject.tsx` `trackTip`). Not checked on screen in Babylon (UX register A1, `docs/UX-SWEEP-2026-12-05.md`) |
| `PlateOutline` is retired from the live app but kept wired | IMPLEMENTED | `ObjectViewport.tsx:128` draws only `props.plate`; `App.tsx` passes no `plate=`; `usePlateArrange.ts` comment |

## Open Questions

- Which renderer is the shipping default is only `?renderer=babylon` vs absent: nothing records when Babylon becomes default.
- `UnitObject.tsx` (759 lines) is named debt: the next cut is the two drags' ray and target logic; no owner/date.
- Two copies of each Support Edit pointer flow (r3f and Babylon) can drift in anything not routed through geocore or `supports/tipMove.ts`; only the walk catches it.
- `useScreenBrush` and `paintStroke` keep duplicated six-line listener wiring until strokes are discardable (geocore change).

## Verification

- Run: `npx vitest run src/components/viewport` (key files: `viewportPort.test.ts`, `dragSession.test.ts`, `clickOwner.test.ts`, `toolSurface.test.ts`, `tipMarkSplit.test.ts`, `babylonTransform.test.ts`).
- Walk: `npm run walk` (three.js) and `npm run walk -- --renderer=babylon`.
