# Support-pipeline goldens (`src/goldens`)

## Overview
Regression harness for the whole support pipeline (import -> placement -> support mesh -> export plan -> check) run on fixed synthetic models and reduced to exact JSON. `fixtures.ts` defines the models and settings variants, `pipeline.ts` re-implements "the way the app runs it" and produces a snapshot, `goldens.test.ts` compares against stored `__snapshots__/*.json` (16 files: cube-overhang x4, knot x3, thin-slab x3, v-ridge x6; JSON only, so no contract of its own). `pipeline.ts`/`fixtures.ts` are also reused as test helpers by other folders. No `README.md`.

## Interface
- `GoldenVariant` (`fixtures.ts:11`: default, tree, roof, low-poly, ridge-30, ridge-60, reinforce-off-30/45/60), `GoldenFixture { name, mesh, rotation, variants, expectedChanges?, notes? }` (`:15`), `GOLDEN_FIXTURES` (`:170`).
- `supportedUnit(fixture, variant): PrintUnit` — `pipeline.ts:133` (import + automatic Generate with the variant's settings).
- `goldenSnapshot(fixture, variant)` (`:139`), `GoldenSnapshot` (`:181`), `goldenName` (`:183`), `meshHash` (`:56`, FNV-1a over positions rounded to 1e-5 mm then indices), `assertFinite` (`:191`), `formatGolden` (`:202`), `goldenDiff(expected, actual, limit=15)` (`:219`).
- Writer: `scripts/update-goldens.ts` (`npx vite-node scripts/update-goldens.ts`; refuses when `process.env.CI`), outside this folder.

## Invariants
- Output is deterministic and rounded: points to 1e-6 mm with `-0` as 0 (`round`, `pipeline.ts`), hashes over rounded values, the sampled-triangle PRNG is seeded from the fixture name (`stringSeed`, `seeded` mulberry32).
- Snapshots are only written by hand, never in CI (`update-goldens.ts` first lines); the test never writes.
- A missing snapshot fails with a message naming the update command (`goldens.test.ts`: `expect(stored, 'missing snapshot …')`).
- Non-finite numbers anywhere in a snapshot fail (`assertFinite`, called before comparison).
- `expectedChanges` marks a golden a later task is allowed to change and labels the test title; all others must match exactly.
- Preview and export builds of a customised unit have identical geometry; customising two contacts changes only those two contacts' components (`goldens.test.ts` second `describe`).
- Production code must not import `goldens/**` (it is test support): `importOracleBoundary.test.ts:5` excludes `./goldens/**` from the production glob; `core/imports.test.ts:33,106` flags goldens imports from production.
- Real engine: `fixtures.ts` imports `scripts/test-support/rustImport` (`importStl`), i.e. the vendored Rust/wasm importer, not a TypeScript parser.

## Side Effects
- Tests only: loads the wasm engine through the node adapter; reads `__snapshots__` via `import.meta.glob(..., '?raw')`. Pipeline functions are pure given the engine.
- `update-goldens.ts` (outside) writes `src/goldens/__snapshots__/*.json`.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/{core/analysis,supports/*,core/supports/*,state/transform}` (placement, `unitSupportMesh`, `checkSupportProblems`, `placeGeneric`, `planExport`, `encodeStl`), `../state/import` (`placeImportedUnits`), `../state/project` (`emptyScene`, `PrintUnit`), `scripts/test-support/rustImport.ts`.
- Used by (tests): `src/supports/knotIslands.test.ts`, `src/supports/liftPlate.test.ts`, `src/workers/babylonContract.test.ts`, `src/workers/resultPath.test.ts`, plus `goldens.test.ts` itself; `scripts/update-goldens.ts`.
- Shared state / events: none (no reducer, no globals).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| The golden pipeline mirrors the app's Generate/check path | ASSUMED | comments "(App: importFiles)", "(App: generate)", "(App: runCheck)" at `pipeline.ts:87,93,121`; `generate()` re-implements the lift/orientation arithmetic locally and nothing ties it to `useRegenerate`/`App.tsx` |
| Snapshots are never rewritten by the test run | IMPLEMENTED | `goldens.test.ts` only reads; writer is `scripts/update-goldens.ts` |
| Float noise below 1e-6 mm cannot show in a snapshot | IMPLEMENTED | `round` in `pipeline.ts`; `meshHash` uses 1e5 scale (coarser) |
| Goldens cover aligner/denture dental flows | DIVERGES | fixtures are synthetic generic-support models (`cube-overhang`, `knot`, `thin-slab`, `v-ridge`); no dental profile appears in `GOLDEN_FIXTURES`, while the app's live path is the dental flow |
| `expectedChanges` entries are removed after the change lands | INTENDED | `fixtures.ts:20-24` comment; nothing enforces expiry |
| Hash collision/precision hides a real mesh change | ASSUMED | 32-bit FNV over 1e-5-rounded coordinates (`meshHash`); counts (`vertices`, `triangles`) are recorded beside it (`meshSummary`) |

## Open Questions
- Do the goldens still exercise what ships (dental flow, geocore-built supports) or only the legacy generic placement (`placeGeneric`)?
- Is `pipeline.ts` (production-shaped logic) better under `scripts/test-support/` than `src/`, given that the boundary tests already special-case `src/goldens`?

## Verification
- Run: `npx vitest run src/goldens`
- Regenerate (intended output change only): `npx vite-node scripts/update-goldens.ts`
