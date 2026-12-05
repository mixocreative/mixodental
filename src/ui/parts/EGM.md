# UI parts (`src/ui/parts`)

## Overview
One shared control: the print-angle dial. `TiltDial.tsx` is the React view (plain HTML elements, a CSS custom property per tick, no SVG so a designer can restyle with CSS); `tiltDialGeometry.ts` is the pure arc/angle/value maths with no React. Documented by the legacy `../README.md` ("`parts/`" row); this folder has no `README.md` of its own.

## Interface
- `TiltDial({ min, max, step, value, band?, label, disabled?, ticks?, onChange })` — `parts/TiltDial.tsx:28`. Drag or arrow keys; every change calls `onChange(snappedValue)`.
- `tiltDialGeometry.ts` (all pure): `ARC_HALF_DEG = 120` (:8), `valueToAngle` (:11), `angleToValue` (:17), `polar` (:22), `arcPath` (:28), `valueFromPointer(rect, clientX, clientY, …)` (:40), `DIAL_TICK_COUNT = 25` (:51), `DialTick` (:54), `dialTicks(min, max, band, count)` (:64), `keyValue(key, {value,min,max,step})` (:82).

## Invariants
- The arc is 240 degrees open at the bottom (`ARC_HALF_DEG = 120`, `tiltDialGeometry.ts:8`).
- Inline `style=` is limited to the computed angle (`--tick-angle`, `--knob-angle`); colours, sizes and shadows stay in `.tilt-dial*` rules (`TiltDial.tsx` `angleVar`, comment above it). `src/ui/noColourLiterals.test.ts` enforces the "no inline colour" half.
- The dial never emits a value outside `[min, max]` or off the `step` grid: snapping lives in `valueFromPointer` / `keyValue` (`tiltDialGeometry.ts:40,82`).
- Ticks inside `band` carry `is-on` (`dialTicks`, `tiltDialGeometry.ts:64`).

## Side Effects
- `TiltDial` calls the caller's `onChange` on pointer and key events; it takes pointer capture on press (`TiltDial.tsx:50`, `setPointerCapture?.`) and releases on up/cancel (`:70`). No storage, no network, no globals.
- `tiltDialGeometry.ts` has none.

## Cross-Module Interactions
- Depends on: React only; geometry module is leaf. CSS rules in `src/styles.css` (`--dial-size`) — not a code import.
- Used by: `src/kit/Catalogue.tsx` (imports `../ui/parts/TiltDial`); `src/components/DentalSteps.tsx` (the print-angle control).
- Shared state / events: none. Controlled component: the parent owns `value`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Dial built from HTML elements, not SVG, so CSS alone restyles it | IMPLEMENTED | `TiltDial.tsx` header comment + `angleVar` returning only a CSS var |
| Pure geometry is separated from the view and tested alone | IMPLEMENTED | `tiltDialGeometry.ts` has no imports of React; `tiltDialGeometry.test.ts` |
| `TiltDial` takes no colour from props; every colour is a stylesheet token | INTENDED | header comment of `TiltDial.tsx`; enforced by `ui/noColourLiterals.test.ts`, not read here |
| Pointer drags are captured so they continue off the dial | IMPLEMENTED | `TiltDial.tsx:50` |

## Open Questions
- `TiltDial.tsx:70` routes pointercancel to the same handler as pointerup; whether a cancelled drag should revert the value rather than commit it is undecided.

## Verification
- Run: `npx vitest run src/ui/parts`
