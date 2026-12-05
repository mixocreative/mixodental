# Denture settings and rules (`src/denture/settings`)

## Overview
The denture's operator-facing options and how they become engine rules and support settings. `dentureOptions` is the stored option set and its validation; `dentureRules` maps options (plus a type's pinned rules and the unit's Overhang angle) onto engine rule names, sending only non-defaults; `dentureSupportSettings` builds the settings a new denture starts with (profile preset, the denture raft, overhang 60); `DentureSettingsSection` is the Step 2 settings block.

## Interface
- `DentureOptions`, `ModelLandingDefault`, `DEFAULT_DENTURE_OPTIONS`, `CLEARANCE_FLOOR_LIMITS`, `normalizeDentureOptions(value)` (`dentureOptions.ts:10,8,19,22,27`).
- `rulesOfOptions(options)`, `overhangRuleOf(settings)`, `dentureRulesOf(unit, profileId?, settings?)`, `startingOptionsOf(unit, profileId)` (`dentureRules.ts:20,29,39,51`).
- `dentureSupportSettings(profileId, current?)`, `DENTURE_RAFT`, `DENTURE_RAFT_EDGE_FROM_PLATE_DEG=40`, `DENTURE_OVERHANG_DEG=60` (`dentureSupportSettings.ts:40,20,12,34`).
- `DentureSettingsSection({options, onChange})` (`DentureSettingsSection.tsx:18`).

## Invariants
- `normalizeDentureOptions` throws on an unknown landing, a non-boolean `lowOutsideAllowed`, or a clearance outside 0.5-1.5 mm; a missing field reads as its default (`dentureOptions.ts:27-34`).
- Only a value that differs from the engine default is sent as a rule, so a unit at defaults builds as the batch does (`dentureRules.ts:22-24`).
- Rule order of precedence: the type's pinned rules, then options, then the Overhang angle; later spreads win, and a type may not pin the latter four (`dentureRules.ts:43`, comment `:35-37`).
- `overhangRuleOf` sends `overhangAngleDeg` only when `scatterAngle` is finite and differs from the SHARED default 45 (`dentureRules.ts:29-32`).
- A unit that is already a denture of this profile keeps its own options; otherwise the type's seed overlays what it had (`dentureRules.ts:51-55`).
- `dentureSupportSettings` keeps the ID `labelText` from `current` and layers: engine defaults, profile preset, raft, `scatterAngle: 60`, then a type's seed (`dentureSupportSettings.ts:41-42`).
- Each settings change goes through `onChange` with the whole new option set (one undo step) (`DentureSettingsSection.tsx:23,29,33`).

## Side Effects
- None in the pure modules. `DentureSettingsSection` renders `t()` text and calls `onChange` only.
- `dentureRulesOf`/`startingOptionsOf` read the type registry (`typeRulesOf`, `typeOptionsSeedOf`, `typeSettingsSeedOf` in `src/dentalTypes/typeRules.ts`).

## Cross-Module Interactions
- Depends on: `src/dentalTypes/typeRules`, `@mixo-geocore/host/{supports/generateRules,core/supports/settings,dental/dentureProfiles}`, `src/state/project` (`PrintUnit` type), `src/components/{Field,Panel,RangeField}`.
- Used by: [steps/orient](../steps/orient/EGM.md) (settings, rules, starting options), [steps/supports](../steps/supports/EGM.md) (rules, options, section), [check](../check/EGM.md) (`dentureRulesOf`), `src/dentalTypes/typeRules.ts` (imports `dentureOptions`), `state/dentureState.ts` ([state](../state/EGM.md)) (`normalizeDentureOptions`), `typelab/profileSelect.ts` (per comment, shares `DENTURE_OVERHANG_DEG`).
- Shared state / events: stored at `PrintUnit.denture.options` and `PrintUnit.settings.scatterAngle`; scene command `denture/set`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A unit at defaults builds exactly as the batch does | INTENDED | `dentureRules.ts:9-10,14-15` |
| Overhang default for a denture is 60 while the rule is sent only when it differs from 45, so a denture at its own default always sends `overhangAngleDeg: 60` | DIVERGES (with the comment's "unit at the defaults sends nothing") | `dentureRules.ts:14-15,31` vs `dentureSupportSettings.ts:34,42` |
| The Type Lab built-in denture run reads the same overhang number | INTENDED | comment `dentureSupportSettings.ts:30-32`; `typelab/profileSelect.ts` not read |
| Raft values yield a 40 degree edge from the plate | IMPLEMENTED | `dentureSupportSettings.ts:20-25` (`90 - 40`) |
| The clearance floor range 0.5-1.5 matches the engine's own limits | ASSUMED | comment `dentureOptions.ts:21`; no engine check read |
| `DentureSettingsSection` labels `Last-resort clearance` are passed raw to `RangeField` (not through `t()`) | ASSUMED (RangeField translates) | `DentureSettingsSection.tsx:31` vs `:20` |
| Options absent in a saved unit equal defaults | IMPLEMENTED | `dentureOptions.ts:28`, `dentureRules.ts:43` |

## Open Questions
- Is sending `overhangAngleDeg: 60` for every default denture intended? The batch comment implies the engine's own default; if the engine default is 45 the batch must send 60 too.
- `dentureRulesOf` has three call shapes (unit only; with profile; with settings), and `startingOptionsOf` is chosen by whether `profileId` is given; a caller passing `profileId` on a unit that is already that profile gets `unit.denture.options` (same result), fine, but easy to misuse.

## Verification
- Run: `npx vitest run src/denture/settings`
