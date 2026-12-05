# Support core remainder (`src/core`)

## Overview
What is LEFT of the portable support core inside the app. The engine (placement, support mesh builder, checks, budgets, job gate,
`vec3`, `transform`, `WorkerTask`/`serveTask`, the Rust/wasm geometry) moved to the vendored `@mixo-geocore` packages
(`vendor/mixo-geocore/host`, `editing`, `pkg-browser`; see [the boundary doc](../../docs/GEOCORE-BOUNDARY.md)). What stays here is app-owned but
framework-free: coordinate conventions, the left-handed (Babylon) mirror, the plate triangle ledger, two import pre-checks and the
drawn-path geometry. `src/core/analysis/` holds ONLY dental tests today (no production files). The portability rule (no React,
three.js, DOM, Vite-only syntax, no app modules) is enforced by `./imports.test.ts` for THIS tree only.

## Interface
- `conventions.ts`: constants `UP`, `UNITS='mm'`, `HANDEDNESS='right'`, `WINDING='ccw-outward'`, `EULER_ORDER='XYZ'` (`conventions.ts:7-19`). Documentation-as-code: only `src/anyModel/layFlat.ts` imports them.
- `handedness.ts`: `toLeftHanded`/`fromLeftHanded` (mesh, Z mirrored, indices shared), `toLeftHandedVector`/`fromLeftHandedVector`, `toLeftHandedMatrix`/`fromLeftHandedMatrix` (`handedness.ts:19-57`).
- `plateLedger.ts`: `PlateLedger` class (`:34`) with `reserved`, `settle`, `open(): PlateReservation {hold, release, commit}` (`:15-26`), `PlateScene {ids, triangles}`.
- Children: [`./surfacePath/EGM.md`](./surfacePath/EGM.md) (anchor-path geometry), [`./import/EGM.md`](./import/EGM.md) (STL header + triangle estimate).

## Invariants
- Right-handed, +Y up, millimetres, CCW-outward triangles, Euler XYZ radians is THE app convention; a left-handed host converts only at its boundary with `handedness.ts` (`conventions.ts:1-4`).
- The mirror negates Z only and does NOT swap indices, so triangle index = pick `faceId` and the mesh stays outward-facing in a left-handed scene; every conversion is its own inverse (`handedness.ts:10-15`).
- `PlateLedger.open().hold` runs `check(scene + other holds + this hold)` and records the hold in the same synchronous step, so two imports started together cannot both pass (`plateLedger.ts:53-57`); a failed check leaves the earlier hold untouched.
- A committed hold ends only when EVERY unit id it names is in the scene (`plateLedger.ts:47`); `release` ends it unconditionally (`:58`).
- Everything under `src/core/**` (tests included, `imports.test.ts` itself excluded) may import only `src/core/`, vendored `@mixo-geocore/host|editing/`, `tools/*.json`; tests may also read `docs/dental-reference/*.json`, `src/goldens/`, `scripts/test-support/` (`imports.test.ts:24-35`).

## Side Effects
- `PlateLedger` holds mutable in-memory state (a `Set<Hold>`); one module-level instance (`PLATE`, `src/components/useImportFiles.ts:39`) is shared by every import of a session. No I/O, no globals elsewhere.

## Cross-Module Interactions
- Depends on: `@mixo-geocore/host/core/analysis/types` (`TriangleMesh`), `host/core/transform` (`Matrix4`), `host/core/vec3` (`Vector`) in `handedness.ts`.
- Used by: `src/components/useImportFiles.ts` (`PlateLedger`, `estimateTriangles`), `src/components/viewport/babylon/viewportScene.ts` and `babylonViewportPort.ts` (handedness), `src/anyModel/layFlat.ts` (conventions), `src/items/refusalOf.ts` and `../workers/stlSession.ts` (STL errors), many viewport/dental modules (`surfacePath`).
- Shared state / events: no reducer actions. The ledger is the cross-import coordination point; the budgets it calls (`check`) come from `@mixo-geocore/host/core/budget` (`assertTriangleCapacity`, `refusalLimit`).
- Engine boundary: this folder must not grow engine code. Placement rule (geocore doc section 2): a math/mesh primitive mixomesh could want -> geocore `host/core`; a value or UI default -> mixodental.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| `README.md` module table (`vec3.ts`, `jobs.ts`, `budget.ts`, `jobGate.ts`, `transform.ts`, `analysis/*.ts`, `supports/*.ts`, `import/stl.ts`, `import/weld.ts`, `acosf.ts`) describes `src/core` | DIVERGES | those files are absent here; they live under `vendor/mixo-geocore/host/core/*` (`vec3.ts`, `jobs.ts`, `budget.ts`, `jobGate.ts`, `transform.ts`, `analysis/`, `supports/`); `src/core/analysis/` has only `*.test.ts` |
| README "Worker contract" cites `src/workers/WorkerTask.ts`, `serveTask.ts`, `jobActivity.ts`, `sourceCache.ts`, `meshProtocol.ts` | DIVERGES | now `vendor/mixo-geocore/host/workers/{WorkerTask,serveTask,jobActivity,sourceCache,meshProtocol}.ts`; `../workers/` holds only the app's own clients, protocols and workers |
| README "Not yet portable" lists `src/supports/unitSupports.ts`, `jobRunner.ts`, `export.ts` as app glue | DIVERGES | `unitSupports`, `jobRunner`, `export` now live in `vendor/mixo-geocore/host/supports/`; `src/supports/` keeps `addOutcome`, `selection`, `tipMove`, `buriedCache`... |
| README: `imports.test.ts` enforces portability for `src/core/**` AND `src/editing/**` | DIVERGES | `imports.test.ts` header: scans `src/core` only; `src/editing` was deleted (PE.5b) |
| `src/core` imports no React/three/DOM/app code | IMPLEMENTED | `imports.test.ts:15-60` (forbidden packages, relative-target allowlist, `import.meta`, `window\|document`) |
| Rust/wasm engine is consumed as built, never edited | IMPLEMENTED | `vendor/mixo-geocore/SOURCE.json` hashes + `scripts/vendor-geometry.mjs --check` (`npm run vendor:check`) |
| Handedness mirror is exact and self-inverse | INTENDED | `handedness.ts:10-15`; covered by `handedness.test.ts`, not re-run here |
| Two simultaneous imports cannot both pass the plate limit | IMPLEMENTED | ledger logic `plateLedger.ts:53-57`; singleton `useImportFiles.ts:39`; `hold` at `:184,:219`, `release` at `:236,:309`, `commit` at `:277` (every exit path not individually traced) |

## Open Questions
- `README.md` here is the legacy human file (not modified by this pass) and is largely out of date; who owns the correction? The sections "Defined tie rules", "Public API", "Budgets" describe engine behaviour now owned by geocore.
- `conventions.ts` constants have one consumer; is the file a doc or a contract? If a contract, nothing asserts the viewport honours it.
- `PlateLedger` has no `dispose`; a hold from an import that neither commits nor releases (a thrown path) would block the plate until reload.

## Verification
- Run: `npx vitest run src/core` (includes the portability scan `src/core/imports.test.ts`); engine integrity: `npm run vendor:check`
