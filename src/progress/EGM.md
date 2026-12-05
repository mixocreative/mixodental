# Progress indicators (`src/progress`)

## Overview
Every bar, spinner and "waiting" word in the app comes from here. There are exactly three kinds of waiting (`blocking`: operator can do
nothing; `step`: operator can watch/turn the model; `ledger`: background work shown as list rows). `progressTypes.ts` is a pure table + rules
(no React/DOM); `Progress.tsx` is the one component that renders any type from that table. It is UI-only: it does not know about workers or
jobs; callers pass a label and an optional fraction. Legacy human notes: `./README.md` (not modified).

## Interface
- `progressTypes.ts`: `ProgressType = 'blocking'|'step'|'ledger'` (`:22`), `PROGRESS_TYPES` (`:25`), `ProgressStyle`, `PROGRESS_BASE` (`:66`), `PROGRESS_STYLE` (frozen merge of base + per-type delta, `:89`), `progressMeasure(fraction)` (`:103`), `progressShape`, `progressFill`, `progressLayout(type, fraction)` (`:132`), `progressClasses(type, fraction)` (`:155`).
- `Progress.tsx`: `ProgressIndicator({type, label, fraction?})` (`:27`, indicator only, for callers that draw their own words) and `Progress({type, label, fraction?, children?})` (`:41`, full block with `data-ui="progress-<type>"`, `role="status"`, `aria-live="polite"`, `aria-busy` for `blocking`).

## Invariants
- A percentage is shown only when the job supplies a finite `fraction`: `progressMeasure` returns `undefined` otherwise, clamped to 0..100 and rounded (`progressTypes.ts:103-106`). The app never invents a number; this is deliberately not a per-type option.
- The SHAPE follows the measure: with a fraction always a bar; without, the type's `waiting` shape (`progressShape` `:113`). A type cannot draw a bar that looks like a measure it lacks.
- Inline layout is for spinners only; a type that waits as a bar (`ledger`) is `stacked` (`progressLayout` `:132-136`).
- Only `blocking` has a veil and large label (`PROGRESS_DELTA` `:79-81`); `step` changes nothing but `place` (the quiet default); `ledger` uses tone `--red`, waits as a pacing bar, label leading, small (`:84`).
- No call site overrides a type: the component takes `type`, never style props. Colour and size cascade via CSS custom properties; structure does not (`progressTypes.ts:138-152`).
- The only inline style is the bar width (`Progress.tsx:37`), written as a plain `style=` to stay inside `noColourLiterals.test.ts`'s exception for percentages. With no measure a visually-hidden `t('Working…')` is rendered for screen readers (`:75`).
- Each type's tone token must be declared in `src/styles.css` on `.progress--<type>` (checked by `progressTypes.test.ts`) and documented in `docs/ui-styling.md` (`uiStylingDoc.test.ts`).

## Side Effects
- None beyond rendering (DOM nodes, `t()` lookup). `PROGRESS_STYLE` is `Object.freeze`d at the top level only; the per-type style objects are not frozen.

## Cross-Module Interactions
- Depends on: `../i18n` (`t`); styles in `src/styles.css` ("The three kinds of waiting"); the kit catalogue builds its groups from `PROGRESS_TYPES`.
- Used by: `src/App.tsx:2627-2628` (`step`: detecting area, placing supports), `src/components/OrientationBar.tsx:126` (`step`, print-angle scan with a real fraction), `src/components/DentalSteps.tsx:81` (`blocking`: loading), `src/components/JobActivity.tsx:145` (`ledger` indicator per job row), `src/items/CardShot.tsx:180` (`step` indicator on a card), `src/kit/Catalogue.tsx` (renders all three).
- Shared state / events: none (no reducer, no storage). Job progress feeding it is `{fraction, stage}` from workers, throttled to 60 ms upstream (`../workers/EGM.md`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| README "Where each type is used" lists the call sites | DIVERGES (incomplete) | omits `src/items/CardShot.tsx:180` (a `step`-type indicator on a card) and `src/kit/Catalogue.tsx` |
| One piece of work belongs to exactly one type (no double announcement) | INTENDED | `progressTypes.ts:16-18`; no test asserts that a call site does not also narrate in the ledger |
| `blocking` and `step` never offer Cancel; `ledger` where the job allows | INTENDED | README table; cancel UI is in `JobActivity.tsx`, not here |
| `SceneProgress.tsx` is deleted | IMPLEMENTED | no such file under `src` |
| Tone token declared per type in the stylesheet | IMPLEMENTED (by test) | `progressTypes.test.ts` (per README and `Progress.tsx:57-60`); not re-run here |
| `step` appears while print-angle scan runs | IMPLEMENTED | `OrientationBar.tsx:126` shows `step` with `fraction={tilt.done / tilt.total}` |
| Two `step` waits can be on screen at once | ASSUMED (documented observation) | README "A gap that was reported and did not exist"; `App.tsx:2627-2628` ternary shows one of two there, the scan is in `OrientationBar` |

## Open Questions
- `PROGRESS_STYLE` is shallow-frozen only; should the nested objects be frozen so a caller cannot mutate the table?
- `Progress`' `fraction` prop accepts `NaN`/out-of-range and renders `undefined`-measure or a clamped value; is a job reporting `fraction > 1` meant to look "done"?

## Verification
- Run: `npx vitest run src/progress` (and `npx vitest run src/ui/uiStylingDoc.test.ts src/ui/noColourLiterals.test.ts` for the stylesheet and literal guards)
