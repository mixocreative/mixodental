# Dental types (`src/dentalTypes`)

## Overview

Loading, validating and registering the saved dental TYPE files (`types/<category>/<id>[.<YYYYMMDD-HHMMSS>].type.json`,
one JSON bundling a whole profile, its pinned rules, a zone graph, an optional Orient graph and a proof record) so the app
can offer them in its type picker. Categories are `aligner`, `retainer` (printed by the aligner pipeline) and `denture`.
Files are bundled at build time by a Vite glob (`typesReady.ts:32`); every engine realm (main thread and each worker) must
register them itself, which is why entry points await `typesReady()` in place of `geometryReady()`. Shared plain-JS
(`.mjs`) modules are also read by the Type Lab workbench server and page (`typelab/`). No legacy README in this folder.
Design docs: `docs/TYPE-PIPELINE.md`, `docs/REVIEWER-OVERHAUL-PLAN.md` (3f saves), `docs/WORKBENCH-TABS-PLAN.md` (E1).

## Interface

- `typesReady(): Promise<GeometryEngine>` (`typesReady.ts:96`): engine after registering every shipped type once per realm; `registerTypes(files)` (`:62`, exported for tests); `APP_TYPE_DEPS` (`:40`); `shippedBadge(id)` (`:105`), `shippedCategory(id)` (`:111`), `refusedTypes()` (`:114`).
- `discoverTypes(files, deps, known)` -> `{ loaded, refused, inForce }` (`shippedTypes.ts:65`); types `RefusedType`, `LoadedSave`, `DiscoveredTypes`, `KnownProfile`; `FALLBACKS = 1` (`:48`).
- `readTypeFile(text, deps)` -> `{ type, label: 'VALIDATED'|'UNVALIDATED', why, byHand }` (`typeFile.ts:164`); `draftOf`, `badgeProblem`, `engineKindOf`, `TYPE_CATEGORIES`, `TYPE_FILE_FORMAT = 1`; writers re-exported from `typeText.mjs`: `profileText`, `graphText`, `typeFileText`, `typeDigest`, `proofOf`.
- `typeText.mjs`: `canonical`, `typeDigest` (FNV-1a 64-bit, `:24`), `profileText`, `graphText`, `typeFileText`, `proofOf`.
- `typeSaves.mjs`: `STAMP`, `idLooksDated`, `saveOf`, `savesByType` (newest first), `saveName`, `saveRefusal`, `clashRefusal`, `stampWords`.
- `typeGraphs.ts`: `zoneGraphProblems(graph, rules)`, `orientGraphProblems(graph)`, `rememberTypeGraphs(profileId, zone, orient)`, `typeHasSides(profileId)`, `applyTypeGraphs(profileId)`.
- `typeRules.ts`: `UNIT_OWNED_RULES` (`:20`), `typeRuleProblem(rules)`, `rememberTypeRules`, `typeRulesOf`, `typeSettingsSeedOf`, `typeOptionsSeedOf`.
- `appDefaults.ts`: `ALIGNER_TYPE_ID = 'aligner-generic'`, `NOT_OFFERED` map, `appDefaultProfile(kind)`, `offeredType(id, current)`.

## Invariants

- NEVER SILENT, NEVER GENERIC: a file that cannot load goes on the refused list with its reason, never dropped and never replaced by the built-in type (`shippedTypes.ts:9-11,71,76,85`).
- Only the newest save of a type is offered; if it fails, ONE older save is tried (`FALLBACKS`), and the newest stays on the refused list with "using the save of <stamp> instead" (`shippedTypes.ts:74-85`). "Newest" comes from the file NAME, never file time (`typeSaves.mjs:7-10`).
- A type id may not end like a save stamp, and its file must say the category/id its path says (`typeFile.ts:178`, `shippedTypes.ts:98`); ids and names may not collide with an earlier or built-in profile, in any language (`shippedTypes.ts:103-106`).
- Required keys are all required and unknown keys are refused (`typeFile.ts:167-169`); the profile is parsed by the same strict parser as a built-in and its `id` must equal the type id (`:181-182`).
- The proof record is never trusted: fingerprints are recomputed (`labelOf`, `typeFile.ts:230-239`); `draftOf` drops the record AND the hand override on every edit (`:148-151`). There is NO proof gate on loading: a type that reads cleanly loads whether VALIDATED or not (`shippedTypes.ts:13-14`).
- Registration is all-or-nothing per type; an engine refusal moves it to the refused list (`typesReady.ts:81-86`). A retainer registers as an ALIGNER profile (`engineKindOf`, `typesReady.ts:70`).
- Graph slots are engine-global: every denture job must call `applyTypeGraphs(profileId)` first (`typeGraphs.ts:69-74`); a validation call sets then ALWAYS clears the slot (`engineProblems`, `:41-51`).
- Four pinned rules (`overhangAngleDeg`, `dentalModelLanding`, `lowOutsideAllowed`, `lastResortClearanceMm`) are unit-owned: they seed a new unit's controls, never ride in jobs (`typeRules.ts:20,52-60`).
- New work starts on `aligner-generic` only if it is loaded as category `aligner`; otherwise the engine default (`appDefaults.ts:30-31`). `reference-aligner` and `aligner-density-1-5` are kept for old projects but not offered unless a model already carries them (`:24-27,34`).
- The fingerprint writers exist ONCE (`typeText.mjs`) so the app, the workbench server and the workbench page agree.

## Side Effects

- Module-level state per realm: `found`, `badges`, `categories`, `ready` promise (`typesReady.ts:53-55,93`); `byProfile` map of graphs (`typeGraphs.ts:20`); `byProfile`, `settingsSeeds`, `optionsSeeds` maps of rules (`typeRules.ts:47-49`).
- `registerTypes` calls `registerAlignerProfile` / `registerDentureProfile` (mutating the host's profile lists) and `console.warn`s the refused list (`typesReady.ts:70-72,89`).
- `typeGraphs.ts` calls `setZoneGraph` / `setOrientGraph` on the engine (global slot per realm), including a final clear after each validation.
- Bundle: the glob inlines every save into the bundle; a test fails past 1 MB (`typesReady.ts:26-31`).

## Cross-Module Interactions

- Depends on: `@mixo-geocore/host/dental/{alignerProfiles,dentureProfiles,registerProfile,dentalKind,zoneGraph,orientGraph}`, `@mixo-geocore/host/workers/geometryClient`, `@mixo-geocore/host/supports/generateRules` (`RULE_NAMES`), `@mixo-geocore/host/geometryVersion.js`; `../denture/settings/dentureOptions` (`normalizeDentureOptions`, `typeRules.ts:17`); `/types/*/*.type.json` at build.
- Used by: `src/main.tsx` and every worker entry (`analysisWorker`, `importWorker`, `meshWorker.entry`, `projectWorker`, `denture/engine/dentureWorker`) via `typesReady`; `src/App.tsx` (`appDefaultProfile`, `typeHasSides`); `src/components/{purposes,PurposeSelect}.ts(x)`, `src/items/ItemsPage.tsx` (picker, categories, refused list); `src/denture/engine/dentureCore.ts` (`applyTypeGraphs`); `src/denture/settings/{dentureRules,dentureSupportSettings}.ts` (`typeRulesOf`, seeds); `typelab/{typeCatalog,typeCatalogRun,typeInForce,serve.mjs,typeDraft.mjs}`; `scripts/{walk,real-scan-gate-lib}.mjs`, `scripts/perf/tiltStabilityProbe.ts`.
- Shared state / events: the host profile registries; engine graph slots; refused-type list read by the Items page; no reducer actions. Related: [`../dental/EGM.md`](../dental/EGM.md) (`supports.dentalAuto`, `typeHasSides` guard on Flip), [`../anyModel/EGM.md`](../anyModel/EGM.md) (the "no type" card path).

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Unreadable type files are refused with a reason, not replaced | IMPLEMENTED | `shippedTypes.ts:71,76,85`; `refusalOf` `:91-109` |
| Newest save wins, one fallback | IMPLEMENTED | `shippedTypes.ts:48,74` |
| Build ships only newest + one fallback per type | DIVERGES (all saves are bundled; a `shortcut:` comment says so, guarded by a 1 MB test) | `typesReady.ts:26-32` |
| Pinned rules an aligner/retainer does not read are refused | DIVERGES in the app: `unreadBy: () => []`, so only the workbench catches it | `typesReady.ts:43` vs `typeFile.ts:193-194` |
| Pinned rules of an aligner/retainer type take effect | DIVERGES (rules are remembered only in the denture branch) | `typesReady.ts:70-77` |
| A saved type's zone graph for an aligner is the locked aligner graph and does nothing | INTENDED | `typeFile.ts:200-201`; `typesReady.ts:73-75` comment |
| No proof gate | IMPLEMENTED | `shippedTypes.ts:13-14`; `refusalOf` ignores `label` |
| `typeGraphs.ts` restores the default slot after a failed validation | IMPLEMENTED | `typeGraphs.ts:41-51` |
| Seeded (unit-owned) rule values must be showable by the control | IMPLEMENTED | `typeRuleProblem` `typeRules.ts:38-45` |
| `NOT_OFFERED` reasons (density 1.5 loses the stable print angle on 3 of 10) | ASSUMED (measured once by `scripts/perf/tiltStabilityProbe.ts`, not re-checked here) | `appDefaults.ts:26` |
| Fingerprints are stable across app/workbench | INTENDED (shared module); tested by `typeFile.test.ts` | `typeText.mjs:1-8` |
| Registration of a type "falls back to the older save" when the ENGINE refuses it | DIVERGES (only the reader falls back) | `typesReady.ts:82-84` shortcut comment |
| `typeGraphs.ts` has its own test | DIVERGES (no `typeGraphs.test.ts`) | folder listing |

## Open Questions

- `registerTypes` is not idempotent beyond `typesReady`'s `ready ??=`: a second call with the same files would find ids already `known` and refuse every type as a duplicate (`shippedTypes.ts:103`). Is `registerTypes` only ever called once per realm (tests aside)?
- `rememberTypeRules` is called only for denture types, yet the reader accepts rules for aligner types when `unreadBy` is permissive. Should the app refuse them (parity with the workbench) or register them?
- The graph slots are global per realm; two concurrent denture jobs on different types in one realm would interleave `applyTypeGraphs`. Is jobs-run-one-at-a-time guaranteed by the worker client?

## Verification

- Run: `npx vitest run src/dentalTypes` (per its own comments `typesReady.test.ts` also guards that no entry point still awaits `geometryReady` and the 1 MB bundle limit).
