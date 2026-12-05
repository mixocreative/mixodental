# Scene map (`src/scenes`)

## Overview
A pure data table naming the three whole-screen scenes (`start`, `object`, `bench`), whether each is switched on, where control falls back if one is off, and the one route decision that matters today: where the step flow ends (`FLOW_END = 'export'`). It exists so "which scenes are there / what happens if I switch one off" has one answer and a test can refuse a flag that strands the operator. Legacy narrative: `./README.md` (not modified). The bench scene's own contract: [../bench/EGM.md](../bench/EGM.md).

## Interface
- `SceneId = 'start'|'object'|'bench'`, `SCENE_IDS` — `sceneMap.ts:25,28`.
- `SceneScope = 'run'|'object'` (`:39`), `SceneFallback { goTo, why, carries[], except[] }` (`:42`), `SceneSpec { id, title, purpose, owns, scope, repeats, enabled, fallback?, doors? }` (`:54`).
- `SCENES: Readonly<Record<SceneId, SceneSpec>>` (frozen) — `:80`.
- `FlowEnd = 'export'|'bench'` (`:121`), `FLOW_END` (`:124`, currently `'export'`), `flowEndsAtExport()` (`:127`).
- `enabledScenes()` (`:130`), `sceneEnabled(id)` (`:133`), `sceneOrFallback(id)` (`:139`, uses `SCENES[id].fallback!.goTo`), `sceneOf({ startScreen, mode })` (`:142`: a start screen wins; else `mode==='dental' ? 'object' : 'bench'`).

## Invariants
- A switched-off scene must declare a `fallback` whose `goTo` is itself enabled and whose `carries` is non-empty (`sceneMap.test.ts`; `sceneOrFallback` non-null-asserts `fallback` at `:139`).
- `FLOW_END` governs only the end of the last dental step. `dental.exit` always lands on the bench regardless (comment `sceneMap.ts:111-113`).
- `flowEndsAtExport()` is the single question call sites ask: sole non-test caller read is `src/dental/dentalCommands.ts:13`.
- `sceneOf` is total over `(startScreen, mode)`: any `mode !== 'dental'` with no start screen is the bench, including `edit` and `zones` (`:144`).
- Doors to the bench that must remain while the flow ends elsewhere: the "Any model" key and opening a saved project (`SCENES.bench.doors`, `:95-98`).

## Side Effects
- None. `Object.freeze` on the table; no I/O.

## Cross-Module Interactions
- Depends on: type-only `@mixo-geocore/editing/types` (`EditMode`).
- Used by: `src/dental/dentalCommands.ts:13` (`flowEndsAtExport`) is the ONLY importer outside this folder (grep `sceneMap'` over `src/`).
- Shared state / events: reads `startScreen` (App state `useState<StartScreenId | null>('drop')`, `App.tsx:218`) and `session.mode` only, and only when a caller passes them to `sceneOf` (no runtime caller).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| All three scenes are enabled; Step 3 writes its own STL and returns to the start screen | IMPLEMENTED | `SCENES` all `enabled: true` (`:82-98`); `FLOW_END = 'export'` (`:124`) |
| `start` scene is made of `task`, `type`, `file` screens | DIVERGES | `sceneMap.ts:84` (`task`, `type` or `file`) vs `StartScreenId = 'drop'\|'items'\|'file'` (`components/StartScreen.tsx:17`) and `./README.md` (`drop`, `items`, `file`; the type screen was removed) |
| `start.scope` is `'run'` and becomes `'object'` when the app grows a multi-object workflow | DIVERGES | the multi-object deck now exists (`src/items`, per-file purposes) yet `start` still says `scope: 'run'` (`:82`, comment `:31-38`); no reader of `scope` was found |
| The `object` scene is entered only when `mode === 'dental'` | IMPLEMENTED | `sceneOf` `:144` |
| A guard test rejects a switched-off scene without a valid fallback | IMPLEMENTED | `sceneMap.test.ts` (per README); `sceneOrFallback` itself would throw on a missing fallback (`:139`) |
| `sceneOf` / `enabledScenes` / `sceneOrFallback` are used at runtime | DIVERGES | grep over `src/` shows `sceneMap` imported by `dentalCommands.ts:13` (only `flowEndsAtExport`); `sceneOf`, `enabledScenes`, `sceneEnabled`, `sceneOrFallback` have no non-test caller |
| Switching `bench` off would take Export/Save with it | ASSUMED | prose in `:114-119`; nothing implements `enabled:false` for any scene, so the fallback path is untested against the real shell |

## Open Questions
- Is the scene table a live router or documentation? `App.tsx` computes screens from `startScreen` / `session.mode` directly rather than through `sceneOf`; two sources of truth if a scene is ever turned off.
- `README.md` still lists the start scene's "type" screen as removed but `sceneMap.ts:84` was not updated.

## Verification
- Run: `npx vitest run src/scenes`
