# Import pre-checks (`src/core/import`)

## Overview
Host-side STL header classification and the pre-parse triangle estimate, used to refuse a too-large file BEFORE it is read.
Parsing and welding are NOT here: they run in Rust (`BinaryStlSession`/`AsciiStlSession`) driven by `../../workers/stlSession.ts`.
Only two production files remain; `stl.test.ts` and `estimate.test.ts` are the tests.

## Interface
- `stlHeader.ts`: `HEADER_BYTES=84`, `FACET_BYTES=50` (`:7-8`), `StlKind`, `StlFormatError` (`code 'bad-stl'`), `StlEmptyError` (`code 'no-mesh'`) (`:13-19`), `stlKind(head, size)` (`:27`), `binaryStlTriangles(head, size)` (`:59`).
- `estimate.ts`: `ESTIMATE_HEAD_BYTES = 1<<20` (`:10`), `TriangleEstimate {triangles, exact}`, `estimateTriangles(head, size, fileName)` (`:17`): `null` when the head does not say.

## Invariants
- Binary vs ASCII is decided like three's STLLoader: header count matches size -> binary; else leading `solid` -> ASCII; an all-caps `SOLID` is ASCII only when the first 84 bytes are text; else binary (`stlHeader.ts:27-36`).
- `binaryStlTriangles` never returns more triangles than the file can hold, so a lying header cannot pass the size refusal (`:62-65`); a size not divisible into whole records throws `StlFormatError`.
- The estimate is exact for binary STL and glTF/GLB, sampled (`exact:false`) for ASCII STL larger than the head (`estimate.ts:34-37`); glTF node recursion is capped at depth 64 (`:73`).
- A damaged header yields `null`, not a throw: parsing then reports the problem (`estimate.ts:23-26`).

## Side Effects
- None (pure functions on byte arrays).

## Cross-Module Interactions
- Depends on: nothing outside the folder (`estimate.ts` imports `./stlHeader`).
- Used by: `src/components/useImportFiles.ts` (estimate before parse), `src/items/refusalOf.ts` (error classes), `../../workers/stlSession.ts` (`stlKind`, `binaryStlTriangles`, the two error classes).
- Shared state / events: error `code`s `bad-stl` / `no-mesh` are mapped to user wording by the error layer in `@mixo-geocore/editing/errors`; `stlSession.ts:16-23` maps the Rust codes `BAD_STL`/`NO_MESH` back to these classes.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| `src/core/README.md` lists `import/stl.ts` and `import/weld.ts` | DIVERGES | neither file exists; only `stlHeader.ts` and `estimate.ts` (see `../EGM.md`) |
| Rust STL session and `stlKind` agree on binary vs ASCII | ASSUMED | `stlSession.ts:26-30` feeds the Rust session from this classifier; parity is checked by `src/workers/stlWasmParity.test.ts`, not read here |
| ASCII estimate is refused only past x1.25 | INTENDED | `../README.md` Budgets section; the x1.25 logic is outside this folder, not located |

## Open Questions
- `stl.test.ts` is named for a parser that no longer exists in this folder; it exercises `stlHeader.ts` via `scripts/test-support/rustImport`. Rename candidate, not a defect.

## Verification
- Run: `npx vitest run src/core/import`
