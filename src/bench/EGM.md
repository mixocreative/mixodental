# The bench scene (`src/bench`)

## Overview
Names and pins "the app at rest": `mode: 'off'`, the workspace with no mode in hand. `benchScene.ts` is pure (no React/DOM) declarative data plus two predicates; `benchScene.test.ts` holds the real session reducer, lock table and gesture function to the three properties the name claims. Legacy narrative: `./README.md` (not modified). Sibling concept: [../scenes/EGM.md](../scenes/EGM.md) (the three scenes; the bench is one).

## Interface
- `BENCH_MODE: EditMode = 'off'` — `benchScene.ts:28`.
- `onBench(state: { mode }): boolean` — `benchScene.ts:31`.
- `BENCH_PROPERTIES = ['nothing-locked','quiet-canvas','every-exit-lands-here']` / `BenchProperty` — `:47,50`.
- `BenchRegionSpec`, `BENCH_REGIONS` (header, left 268 px, viewport, right 300 px, footer 32 px) — `:53,69`; `BenchArrival`, `BENCH_ARRIVALS` (start, exit, leave, finishDental, activeUnitChanged) — `:83,94`.

## Invariants
- Nothing is locked on the bench: `sectionLocked(section,'off')` false for all seven `PanelSection`s and `lockNote(panel,'off')` undefined (`benchScene.test.ts` property 1); and it is the only mode with that property.
- The canvas is quiet: `gesture()` is `{kind:'none'}` (property 2, `benchScene.ts:41`).
- Every exit lands here (property 3); `finishDental` is listed but "not in this build" because the flow ends at its own export (`FLOW_END`, `scenes/sceneMap.ts:124`).
- Region geometry (56/268/300/32 px) is documentation, "not read by any code" (`benchScene.ts:57-58`).
- `BENCH_MODE` must equal `initialSession.mode` (test 1 in `benchScene.test.ts`).

## Side Effects
- None (pure, no I/O). Type-only imports from `@mixo-geocore/editing/{types,locks}`.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/editing/types` (`EditMode`), `@mixo-geocore/editing/locks` (`Panel`, `PanelSection`); the test also uses `editing/session`, `editing/gesture`.
- Used by: `src/App.tsx:154,1244,1256,2551,2631` (`onBench(sessionRef.current)` for enter-edit and drop/hint rules), `src/components/ModeEntry.tsx:4,20`, `src/dental/dentalCommands.ts:12`.
- Shared state / events: reads `EditSession.mode` (App's `session` state / `sessionRef`); session events named in `BENCH_ARRIVALS` are `reduceSession`'s (vendored `editing/session` extended by `src/dental/editingMode.ts`, imported for effect at `src/main.tsx:3`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| `onBench` is the one positive form of `mode === 'off'` | IMPLEMENTED | `benchScene.ts:31`; used at `App.tsx:1244,1256,2551,2631`, `ModeEntry.tsx:20`, `dentalCommands.ts:12` |
| Three properties are enforced by test | IMPLEMENTED | `benchScene.test.ts` (reducer, `sectionLocked`, `lockNote`, `gesture`) |
| `BENCH_REGIONS` match the shell's real layout (56/268/300/32 px) | ASSUMED | "Not read by any code" (`benchScene.ts:57`); not checked against `styles/layout.css` |
| `BENCH_ARRIVALS` event names match `reduceSession` events | INTENDED | `benchScene.ts:84-86` types them as string literals, not as `SessionEvent['type']`, so a rename in the reducer would not fail compile |
| The scene is "reached three ways" | DIVERGES | header `benchScene.ts:11-19` (three ways + a fourth) vs `BENCH_ARRIVALS` with five entries (`:94-100`), pinned by `benchScene.test.ts:64` |
| After Step 3 the operator lands on the bench | DIVERGES | header `benchScene.ts:15-16` (OK in Step 3 lands here) vs `FLOW_END = 'export'` (`sceneMap.ts:124`); README's note flags it, the source comment does not |

## Open Questions
- Should `BenchArrival.event` be typed as `SessionEvent['type'] | 'start'` so the table cannot drift from the reducer?
- Is `BENCH_REGIONS` worth keeping if nothing reads it (only `benchScene.test.ts:65-73` iterates it)?

## Verification
- Run: `npx vitest run src/bench`
