# scripts/ — the map

Most of these are not run by hand: they are the steps `npm run gate` and `npm run walk` are made
of, and a handful are one-off probes kept because re-deriving them cost a day. (No file count here
on purpose - it said "forty" at forty-eight, the same way a row below said 186 at 199.)

**The rule for this folder: never pipe one of these through `tail` or `head`.** The exit code
becomes the pipe's, and the failing check's name is the one line you needed. A 35-minute walk was
repeated for exactly that mistake. **Since 2026-11-20 `shell-guard.mjs` refuses it** rather than
asking you to remember it.

## The gate — what `npm run gate` runs

`gate.mjs` is the orchestrator; these are its ten steps.

| File | Step |
|---|---|
| `gate.mjs` | the orchestrator and the verdict. **It names what it did NOT run**: `SHIP_REQUIRES_NOT_RUN` makes the verdict read `PASS (INCOMPLETE - the ship definition also requires walk, not run here)` when the walk has not run. A `PASS` on the same line as `NOT run: walk` once shipped a 92% support loss |
| `check-no-duplicates.mjs` | one copy of every shared module (`npm run check:duplicates`) |
| `geometry-guard.mjs` + `geometry-allowlist.json` | geometry calls go through the allowed surface; the JSON is the reviewed list of exceptions |
| `no-webgl-gate.mjs` | the app's rules work with no GPU (`npm run gate:nogl`) |
| `real-scan-gate.mjs` + `real-scan-gate-lib.mjs` + `real-scan-gate.test.mjs` | **every engine change runs against all local real patient scans** (`npm run gate:real`). The scans themselves are git-ignored under `samples/<category>/` and are never committed; `samples.mjs` finds them (any depth) and `samplePins.mjs` pins the ones single tests need, by content. The aligner and retainer sets run on the app's own types (`APP_TYPES`: `aligner-generic`, `retainer`, each its newest save), not the engine's built-ins, and the baseline records which save each was made on |
| `real-scan-tier.mjs` | the tier check over those scans (`npm run gate:tier`) |
| `step-screens.mjs` | captures a screen per step (`npm run screens`) |
| `third-party-notices.mjs` + `.test.mjs` + `rust-notices.json` | the notices file, generated after every build; the test keeps it honest |

## The walk — the browser proof

| File | Job |
|---|---|
| `walk.mjs` | the browser checks — the count is `EXPECTED_CHECKS` in the file itself and is not repeated here, because this row said 186 while the code asserted 199 (asserted — a check that silently stops running fails the run rather than printing a smaller number), ~35 minutes, sections `a`–`x`. **4,447 lines, far over the cut limit** — named as debt in `../docs/size-debt.md`. It is the only thing that exercises generate counts, because CI runs it in two shards (`m,q` and `r,u,x,l,s`) that **leave section `a` out**. `npm run walk:locales` runs it across en/ja/zh-Hant, and `npm run walk -- --renderer=babylon` drives the same checks against the Babylon viewport instead of the three.js one |

## The mistake guards — rules that act instead of being remembered

Neither of these is a gate step. They exist because four mistakes on 2026-11-19/20 were each already
written down, in full, with the exact remedy, in notes that were loaded in context at the time. A
rule that must be recalled at the instant a command is typed is not a rule, so these two decide
instead.

| File | Job |
|---|---|
| `shell-guard.mjs` + `.test.mjs` | a **PreToolUse hook** on `Bash`/`PowerShell` that refuses five measured shell traps: a doubled backslash (the Bash tool eats one level **command-wide**, even inside single quotes), a backslash inside interpreter source (`python -c '…"S:\ai"'` writes a BEL - that, not the heredoc, is what corrupted a committed path), a PowerShell backtick escape from the set nobody intends, prose in `-m`/`--body` for git and gh (markdown backticks are command substitution, and have committed three messages with empty spans), and a pipe or `;` **after** a gate. `judge(command, tool)` is pure, so the test drives the rules with no process. **The wiring lives in `.claude/settings.json`, which is untracked here** - this script is the tracked half. **`mixo-geocore` hooks THIS file by absolute path** from its own (gitignored) `.claude/settings.local.json` rather than keeping a second copy, so `GATE` carries that repo's gates too; two copies of a rule drift, and the one that drifts is the one nobody tests. The matcher also covers the terminal and Windows-MCP routes to the same shells, and a matched tool whose input holds no readable command is **reported, not defaulted to empty** - that would have been the guard's own vacuous pass |
| `control-chars.test.mjs` | refuses a control byte in any tracked text file, which is the **backstop** for the above: the guard sees only shell commands, while the Write tool can put the same byte in a file with no shell involved. It found a 0x08 inside a live regex in `../src/ui/art.test.ts` that had been silently disabling that test. It cannot see a `\r?\n` that became a real line break - that is a legal newline |

## The engine — vendoring and smoke

| File | Job |
|---|---|
| `vendor-geometry.mjs` | brings the built engine in from mixo-geocore (`npm run vendor:geometry`, `--check`). **Writes `SOURCE.json`**: the engine commit, its version, and a sha256 per file. Its freshness guard refuses a package older than the last engine commit |
| `geometry-wasm-smoke.mjs` | the wasm answers at all (`npm run wasm:test`) |
| `commits-check.mjs` | every commit not yet pushed typechecks ALONE, not only the tip (`npm run commits:check [range]`, default `@{u}..HEAD`). Each commit's tree goes to `typelab/output/commits-check` by `git archive` and is judged against the tip's run there; the copies are deleted after. Round 42 pushed three commits that failed `tsc` alone (`docs/design.md`) |
| `geometry-wasm-bench.mjs` · `measure-heavy.mjs` · `perf-baseline.mjs` · `perf/` | timing, and the baseline it is compared against. `npm run perf:check` (perf-baseline `--check`, 2x) is a gate step since 2026-12-03; `perf/perf-current.json`'s `target` block holds the last good numbers. Every timed build is COLD (`forget_kept_builds` first): the engine keeps a model's routes and crossing answers between builds since 2026-12-03, so a warm median would hide a cold-build regression. `perf/live-bench.mjs` is the browser side, adding one support included |
| `geometry_wasm_browser_smoke.py` · `geometry_wasm_full_import.py` · `geometry_wasm_heavy_import.py` | the same questions asked from Python, for when a browser result and a node result disagree |
| `node-engine.ts` · `viteNodeCli.mjs` · `host-example.mjs` | running the engine outside the app: the node harness, the vite-node CLI, and a worked host example |

**The vendored engine is consumed as built and never edited here.** A change to it is a change in
mixo-geocore, then a re-vendor.

## Golden files and fixtures

Two different recordings, easy to mix up:

- `fixtures/golden/` is the recorded oracle that replaced the old TypeScript import geometry (U1 / SHIP-PLAN
  rule 6, guarded by `src/importOracleBoundary.test.ts`). It is rewritten by running a parity test with
  `UPDATE_GOLDENS=1 npx vitest run <the parity test file>` (see `test-support/golden.ts`), **not** by
  `update-goldens.ts`. Read a diff row by row before taking a re-record; a golden updated to match a bug is a
  bug with a receipt.
- `update-goldens.ts` rewrites the support-pipeline snapshots in `src/goldens/__snapshots__/`
  (`npx vite-node scripts/update-goldens.ts`; by hand only, never in CI).

`make-heavy-meshes.ts` builds the large inputs. `fixtures/` is a data folder with its own provenance
README: [fixtures/README.md](fixtures/README.md).

## More files in this folder

| File | Job |
|---|---|
| `baselines/real-scan-baseline.json` | the numbers and hashes `npm run gate:real` compares against (no file names). Update only with `-- --update`, for a meant change |
| `meshFile.ts` · `meshFile.test.ts` | reads a scan of any format the app imports (STL, GLB, glTF) as one welded Y-up mesh, for the scripts |
| `samples.test.ts` | a fake `samples/` tree shaped the way the owner keeps it: `<category>/<type>/<file>`, or no type folder |
| `samples-ignored.test.mjs` | guard: nothing under `samples/` but its README can ever be committed |
| `screens-shoot.mjs` | photographs the style book and compares two sets of photographs, the proof a CSS move needs |
| `ui-look.mjs` | `npm run look`: makes the pictures the human-test list asks a person to look at |
| `tilt-measure.ts` | checks that the print angle chosen by the engine's quick score is also the best by the full measure (docs/ORIENT-NODES.md section 9) |
| `buildTranslationPrompt.py` · `applyTranslations.py` | the Gemini translation round trip: rebuild the prompt from the i18n guard's output, then put the reply back onto the right keys in `ja.ts` and `zh-Hant.ts`. See `../docs/translation/` |
| `test_extract_sup_contacts.py` | test of `extract-sup-contacts.py`: the `-sup` line-up must find the pose at any origin and orientation, and refuse one that never fits |

## Dental probes and references

| File | Job |
|---|---|
| `prepare-dental-reference.mjs` | builds `../docs/dental-reference/` from the source material |
| `dental-face-labels.ts` · `probe-dental-edges.ts` · `probe-dental-orientation.ts` · `measure-rim-loops.mjs` | the one-off measurements the dental rules cite. Kept because each cost a day to derive |
| `dental-region-review/` · `dental-reference/` | the region-review tool (own README) and its comparison scripts |
| `extract-sup-contacts.py` | lines ONE scan up with its `-sup` target and finds where its supports touch it; run by `typelab/targetMatch.mjs`, which pairs, keeps and reports (a target is never run as a case) |
| `render-dental-diagnostic.py` · `brush_perf.py` · `trace-art.py` · `art-block.mjs` · `flatten-art.py` | diagnostics and the art pipeline |
| `export-hashes.ts` | hashes of exported output, for comparing runs |

## Test support

`test-support/` (own README) holds the harnesses the vitest suite imports — not tests themselves.

## Assets

`icons.mjs` (`npm run icons:add`) and `gen-fonts-css.mjs` (`npm run fonts`, writes
`src/fonts.css` — do not hand-edit the output).

`flatten-art.py` (`npm run art`, `npm run art -- --check`) is the step AFTER the owner re-exports an
item-type drawing from Illustrator: it flattens polygons and rotated rects back onto the 48x48 grid
`src/ui/assets/art/README.md` promises, refuses to write unless the result paints identical cells, and
leaves an already-plain file untouched.
