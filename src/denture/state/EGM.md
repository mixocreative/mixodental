# Denture unit state (`src/denture/state`)

## Overview
What a denture unit stores beside the shared unit fields, and the rules about its steps and commands. `dentureState` is the accepted policy plus options (`PrintUnit.denture`); `dentureRim` is the operator's drawn rim (`PrintUnit.dentureRim`); `caseFlip` is the sides turned round for one scan (`PrintUnit.dentureFlip`); `dentureStages` says a denture skips the `area` stage; `dentureCommands` registers the "Fix" command and the undo hint. All stored values are plain JSON and are validated on load.

## Interface
- `DentureState`, `normalizeDentureState(value)` (`dentureState.ts:12,19`).
- `DentureDrawnRim`, `engineDrawnRim(unit)`, `normalizeDrawnRim(value)` (`dentureRim.ts:18,24,33`).
- `DentureFlip`, `engineCaseFlip(unit)`, `normalizeFlip(value)`, `toggledFlip(flip, side)` (`caseFlip.ts:14,17,21,27`).
- `stageAfterOrientation(profileId)`, `stageBeforeSupports(profileId)` (`dentureStages.ts:11,14`).
- Importing `dentureCommands.ts` registers `denture.resolveAll` and step hint `dentureChange`, and augments `UiState` with `dentureResolvable` and `dentalKind` (`dentureCommands.ts:9-33`).

## Invariants
- A saved denture state must name a `denture` policy whose profile is known and is of kind denture, a boolean lattice, and string allow ids; duplicates in the allow list are removed; an unknown profile throws with the type file to restore (`dentureState.ts:19-33`).
- A drawn rim must have anchors and points, finite triples, at least `MIN_CLOSED_ANCHORS`/`MIN_OPEN_ANCHORS` anchors and at least as many points as anchors; a bad one stops the load (`dentureRim.ts:33-39`).
- A flip is exactly two booleans; the engine sees `undefined` unless a side is turned; toggling a side twice is no flip (`caseFlip.ts:21-30`).
- The drawn rim is NOT in `DentureState` because Step 1's Next writes that state afresh (`dentureRim.ts:12-14`, `dentureState.ts:9`).
- Every denture job must carry `engineDrawnRim(unit)` and `engineCaseFlip(unit)`; the worker sets the engine's one slot of each first (`dentureRim.ts:9-11`, `caseFlip.ts:9-11`; actual setters `engine/dentureCore.ts:75-79`).
- Next from Step 1 goes to `review` and Back from Step 2 goes to `aligner` for a denture; the aligner keeps `area` (`dentureStages.ts:11,14`).
- `denture.resolveAll` is visible only in dental mode, `review` stage, `denture` kind; enabled only with `dentureResolvable > 0` and not `generating` (`dentureCommands.ts:23,28`).

## Side Effects
- `dentureCommands.ts` mutates the global command registry and step-hint registry at import time (`registerCommands`, `registerStepHints`, `dentureCommands.ts:25,33`). The header says `src/dental/editingMode.ts` imports it so the app entry and test setup have it.
- Validators throw `TypeError` (they are called while loading a project/scene).
- No other I/O.

## Cross-Module Interactions
- Depends on: [settings](../settings/EGM.md) (`normalizeDentureOptions`), `src/core/surfacePath/path` (anchor minimums), `src/dental/dentalSession` (`DentalStage` type), [root](../EGM.md) `jobKind.isDentureJob`, `@mixo-geocore/{host/dental/*, editing/commands}`.
- Used by: `src/state/project.ts` (types; `PrintUnit.denture/dentureRim/dentureFlip`), `src/state/sceneNormalize.ts` (normalizers on load), [engine](../engine/EGM.md)/[check](../check/EGM.md)/[steps](../steps/EGM.md) (`engineDrawnRim`, `engineCaseFlip`), `src/dental/dentalReducer.ts` and `src/dental/flow.ts` (`dentureStages`), `App.tsx` (`caseFlip`).
- Shared state / events: scene commands `denture/set`, `dentureRim/set`, flip commands (in `src/state/project.ts`), registry command id `denture.resolveAll`, step kind `dentureChange`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A project with a removed saved type fails to load with the file name | IMPLEMENTED | `dentureState.ts:22-24` |
| A project will later carry its own copy of the type (unit A2) | INTENDED | comment `dentureState.ts:22-23` |
| `dentureState.ts` points to `drawnRim.ts` for the drawn rim | DIVERGES | file is `dentureRim.ts` (`dentureState.ts:9` vs this folder) |
| `dentureCommands` is imported by `src/dental/editingMode.ts` | DIVERGES | comment `dentureCommands.ts:6` vs the actual import at `src/dental/dentalCommands.ts:7` |
| A type-wide flip lives on the Orient graph, not here | INTENDED | comment `caseFlip.ts:8-9` |
| Normalizers run on every load path | ASSUMED | `sceneNormalize.ts` imports them; coverage of other entry points unchecked |
| `normalizeFlip(undefined)` throws a `TypeError` | IMPLEMENTED | optional chain makes `typeof undefined !== 'boolean'` (`caseFlip.ts:22`) |
| The "Fix" hint text is English in the registry; translated at render | ASSUMED | `dentureCommands.ts:27` uses raw strings |

## Open Questions
- `normalizeDentureState` ignores unknown extra fields silently (it rebuilds the object); a future field would be dropped on load.
- Does `normalizeDrawnRim` check that `points` lie on the model? It checks shape only.

## Verification
- Run: `npx vitest run src/denture/state`
