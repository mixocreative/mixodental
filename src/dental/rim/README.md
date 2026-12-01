# src/dental/rim: rim define mode, Step 1's detour for drawing the rim by hand

This folder owns "Edit rim": the screen where an operator draws, snaps or adjusts the rim of an aligner when
automatic detection did not find it, and turns the drawing into a real rim for the engine. It is part of the
aligner flow described in [`../README.md`](../README.md). Each `x.ts` has its `x.test.ts` beside it.

| File | Job |
|---|---|
| `DentalRimStep.tsx` | the dock of rim define mode: what the operator sees and presses |
| `useRimDrawing.ts` | what the mode does: the edits the viewport and the dock make to the drawing, and Done |
| `rimTarget.ts` | what a press on the rim means. The thing under the pointer decides the act, not an armed tool |
| `rimStepText.ts` | the mode's sentences, pure so they are tested without a browser |
| `rimDraftGeometry.ts` | the drawn rim's geometry as plain numbers |
| `rimLines.ts` | a rim made of several lines: closed loops and open lines, each with a role |
| `drawnRim.ts` | turns a drawn loop into a real rim (engine 61) |
| `meshChain.ts` | an engine session's `surface_path`, wrapped so the drawn rim can follow the mesh surface |
| `contourLoop.ts` | turns an outline of loose segments into its longest ordered loop |
| `snapLoop.ts` | Snap rim: the whole detected loop nearest a click, as a drawing that can be edited further |
| `seedFromDetected.ts` | turns a detected rim (a dense closed curve) back into handles the operator can drag |
| `detectAgain.ts` | Detect again on a detected rim: it runs, it is never a greyed key |
| `seedFromContour.real.test.ts` | the same seeding against a real scan; skipped on a machine without `samples/` (see `npm run gate:tier`) |
