# Dental edit-mode tests and fixture (`src/dental/editing`)

## Overview

Tests for the dental edit mode, grouped by subject (one file per stage: `dentalStep2`, `dentalStep3`, `rimStage`; plus
`commands`, `keys`, `locks`, `status`, `session`, `editSession`, `caseFlip`, `dentalExitStatus`, `dentalStep1Status`) and
ONE non-test source file, `uiFixture.ts`. The subject under test is `../editingMode.ts`, `../dentalReducer.ts`,
`../dentalPredicates.ts` and `../dentalCommands.ts` (see [`../EGM.md`](../EGM.md)). No legacy README in this folder
(the parent README describes it in one table row).

## Interface

- `READY: UiState` - a state with an active, supported object selected and nothing running, the base the tests vary (`uiFixture.ts:6`). Spreads `PRODUCT_NAMING` from `src/productNaming`.
- `STATES: UiState[]` - the exhaustive product of the facts the command registry's rules read (modes `off|edit|zones` x active x heavy x selection x undo x units x generated x generating), small enough to walk whole (`uiFixture.ts:17`).

## Invariants

- The fixture is test support only: it is imported by tests, never by app code (a production import would pull `PRODUCT_NAMING` test values into the bundle; ASSUMED, no boundary test names it).
- `STATES` enumerates only modes `off`, `edit`, `zones`: the `dental` mode is not in the exhaustive walk (no comment says why; dental rows are covered by the per-step tests) (`MODES`, `uiFixture.ts:14`).
- Tests import `../editingMode` (or its parts) for the side effect of registering the mode before first use; the registration itself is the thing under test (`../editingMode.ts:39`).

## Side Effects

- None at runtime: `uiFixture.ts` has no module-level mutable state. Importing the test files registers the dental mode and its commands in the shared `@mixo-geocore/editing` registries (a process-global side effect of `registerEditMode` / `registerCommands`).

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/{commands,types}` (types only), `src/productNaming`.
- Used by: the tests in this folder; no app source.
- Shared state / events: the global command/mode registries of `@mixo-geocore/editing`, populated by importing `../editingMode`.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| One test file per stage plus commands/keys/locks/status | IMPLEMENTED | folder listing: `dentalStep2.test.ts`, `dentalStep3.test.ts`, `rimStage.test.ts`, `commands.test.ts`, `keys.test.ts`, `locks.test.ts`, `status.test.ts` |
| `STATES` walks every combination the registry rules read | INTENDED (comment) | `uiFixture.ts:14-17`; the rules it must cover live in the engine's `editing/commands.ts`, which can grow a new input without this list noticing (ASSUMED) |
| The dental mode's rows are covered by the exhaustive walk | DIVERGES (they are not: `MODES` has no `dental`) | `uiFixture.ts:14` |
| Reducer split (2026-12-05) kept all event behaviour | ASSUMED (covered by `editing/*.test.ts` and `dentalReducer` has no dedicated test file of its own) | `../dentalReducer.ts` has no sibling `.test.ts` |

## Open Questions

- No test imports `reduceDental` or `dentalReducer` by name (grep over `src`); it is reached only through the mode registry. Is a direct pure-reducer test wanted, since the reducer is documented as testable on its own (`../dentalReducer.ts:2-3`)?

## Verification

- Run: `npx vitest run src/dental/editing`
