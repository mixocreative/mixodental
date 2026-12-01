# scripts/fixtures: recorded inputs and expected outputs for the tests

Data, not code: nothing here is read by a person, and nothing here is a patient scan. Everything is either made
by a script in this folder or recorded from a run of the engine. The tests that read it are named per folder.

| Folder or file | Files | What it is | Made by | Read by |
|---|---|---|---|---|
| `knot.stl` | 1 | a small test model (a knot), the input of the browser walk | committed as is | `scripts/walk.mjs`, `scripts/test-support/recordedKnot.ts` and a few tests (the golden fixtures in `src/goldens/fixtures.ts` build their own knot in code) |
| `slab-on-edge.stl` | 1 | a 6 x 20 x 40 mm slab standing on its thin edge, its big face split into many triangles of one flat region | `node scripts/fixtures/make-slab.mjs` | `scripts/walk.mjs` |
| `make-slab.mjs` · `refused-aligner.mjs` | 2 | `make-slab.mjs` writes the slab above; `refused-aligner.mjs` builds a refused aligner at run time from the reference (not committed, the reference is 18 MB) | by hand | the walk and tests |
| `brush/` | 2 | `aligner-brush.json`: a recorded camera and pointer, the brush parity input; `types.ts`: its shape. The generator was retired with the TypeScript oracle | recorded once, kept | the Rust pick and screen-brush parity tests |
| `stl-corpus/` | 27 | 24 small synthetic STL files, each exercising one parser edge: ASCII and binary, odd line endings, BOM, bad numbers, truncated, empty, header-only. No scan data | `npx vite-node scripts/fixtures/stl-corpus/write.ts`, from the cases in `generate.ts`. Regenerate by hand only when a case is added | `src/workers/stlCorpusParity.test.ts`, which fails if a committed file differs from its generator |
| `golden/` | 176 (in four folders below) | recorded expected results, JSON, one per case. Big arrays are stored as a count plus a hash (IDs, indices, masks, compared exactly) or a strided sample (positions, compared within 1e-5 mm) | `UPDATE_GOLDENS=1 npx vitest run <the parity test file>`, only after an intended change; read the diff before committing (rules in `scripts/test-support/golden.ts`) | the parity tests through `expectGolden` in `scripts/test-support/golden.ts` |

## The golden folders

Names are `<fixture>.<variant>.json` or `<area>-<case>.json`. A case that is missing is an error; a mismatch fails.

| Path | Files | What it records |
|---|---|---|
| `golden/` (files at the top) | 43 | import and weld (`import-*`), dental orient and region (`dental-*`), the legacy placement rules (`legacy-*`), rays, overlays and vertex normals on the knot (`knot-*`), the support check, landing rule and tree and brace safety cases (`safety-*`), and `review-reference.json` |
| `golden/builder/` | 84 | the Rust support builder's exports and previews per fixture and setting (`aligner`, `cube-overhang`, `knot`, `thin-slab`, `v-ridge`; one file per export kind) |
| `golden/generic/` | 29 | the generic (non-dental) placement per fixture and rule switch, plus `bookkeeping.json` |
| `golden/rustSupports/` | 20 | edit-session cases on a slab: paint, erase, zones and the landing rule |

Not here: `src/goldens/__snapshots__/` (16 files) records the support pipeline end to end; see `src/README.md`.
