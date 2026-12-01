# Maintaining mixoDental

For the person who changes this repo. What the app is and how to run it: [README.md](README.md). Where the
code lives: the `README.md` inside each folder (start at [src/README.md](src/README.md)).

## Run the gate

CI runs on milestones only, by the owner's decision (see the README). **A push to `main` runs nothing**, so
this local gate is the check. Run it in this order before a push; stop at the first failure.

```powershell
npm run vendor:check
npm test
npm run screens
npm run build
npm run walk
```

| Step | What it proves | Time (this machine, 2026-12-02) |
|---|---|---|
| `npm run vendor:check` | every file under `vendor/mixo-geocore/` matches its recorded hash and the engine version | under 1 s |
| `npm test` | the Vitest suite, including the parity tests, the architecture guards in `src/*.test.ts` and the doc guards | about 3 minutes (170 s for 314 files, 2,325 tests, 1 skipped) |
| `npm run screens` | renders every dental step and state to standalone HTML from fake data (`.stitch/screens/`) | a few seconds (not run here) |
| `npm run build` | `tsc --noEmit`, then the Vite production build into `dist/` | about 30 s |
| `npm run walk` | drives headless Chromium through the editor and checks the workflow end to end | about an hour; older notes say 10 to 30 minutes. Not run here |

- `npm run walk` prints one PASS or FAIL per check and ends with `ALL PASS` only on a complete run. It fails if
  the number of checks differs from `EXPECTED_CHECKS` in `scripts/walk.mjs`. **Read that number from the
  script, not from prose.** `--only=` walks less on purpose and prints `SOME PASS`, which is not a pass of the
  gate. Nothing else may run on the machine meanwhile, and **never edit a source file while it runs**: Vite
  reloads the page under it and the run dies with "Execution context was destroyed". `walk` needs a Chromium
  that Playwright installed; if it says none was found, run `npx playwright-core install chromium` once.
- `npm run gate` runs the first four plus the duplicate check, the engine smoke, `gate:nogl`, `gate:real` and
  `gate:tier`, and writes a receipt to `artefacts/gate/<sha>.json`. It does not run the walk or `npm run fonts`.
  `npm run gate -- --list` names its steps. Observed here: `--list` printed the list and exited 1.
- **After any engine change, including every `npm run vendor:geometry` bump, also run `npm run gate:real`**
  (it needs the private `samples/` scans; without them it fails unless given `-- --allow-no-scans`, and then
  reports NOT RUN).
- Never pipe a gate command through `head` or `tail`: the pipe's exit code replaces the real one.
  `scripts/shell-guard.mjs` refuses it in the AI tooling's shell, but a plain terminal will not stop you.
- A wait in the walk that is flaky is not fixed by a longer timeout. Wait for the settled state: the wait
  polls on `requestAnimationFrame`, so a slow software-GL runner steps over a transient state. Checks `m5b`,
  `m9`, `s` and `u` in `scripts/walk.mjs` carry the long explanation.
- If CI is dispatched by hand (Actions, CI, Run workflow, or `gh workflow run CI --ref main`), reading the run to
  the end is the evidence, and the **check counts** matter, not the green tick: a shard that passed with fewer
  checks than the local run passed vacuously.

## Things that bite

- **`vendor/mixo-geocore/` is generated. Never edit it.** `npm run vendor:geometry` copies it from the
  `mixo-geocore` repo (default `S:\ai\mixo-geocore`, or `--release v<N>` to download a release); `npm run
  vendor:check` verifies it. A fix goes into `mixo-geocore` and is re-vendored. The maps of that code are the
  READMEs in `mixo-geocore` (its `README.md` and the READMEs in each crate and `host/` and `editing/` folder).
  The app refuses to run an engine whose version differs from the one it was built for.
- **Patient scans** live in `samples/` (git-ignored). Never commit one, never put a file name in a doc or a
  test: judge scans by geometry and hash. Only the `-sup` suffix of a name means anything (the owner's
  supported target of that scan). `scripts/samples-ignored.test.mjs` guards the ignore rule.
- **No third-party slicer brand names** anywhere in the code or the UI copy (`src/noBrandNames.test.ts`).
- **Japanese and Traditional Chinese copy** comes from `src/locales/`, with Taiwan wording for zh-Hant; see
  `docs/translation/` and `scripts/buildTranslationPrompt.py` for the translation round trip. The i18n guards
  go red when a key is missing.
- **Two dev servers, one port.** Vite starts on 5173 (`npm run dev`, at `/mixodental/`); another Vite project
  may already hold it. Check the page title, not just a 200.
- **Which code decides what** is in [docs/GEOCORE-BOUNDARY.md](docs/GEOCORE-BOUNDARY.md): engine rules in
  `mixo-geocore`, app glue here.
- **`typelab/built/node-editor.js` is generated** by `npm run review:editor` from `typelab/nodeEditor/`. Rebuild
  it; never hand-edit.
- **`graphify-out/`** is a committed code-map for the optional graphify tool. It is rewritten whole on every
  build, so a large diff there is normal. The code and `docs/` are the source of truth, not the map.

## Large-file debt

Every code file over 600 lines (`vendor/` and `graphify-out/` excluded). Regenerate the table with:

```bash
git ls-files | grep -E '\.(ts|tsx|mjs|js|cjs|css|py|rs|bat)$' | grep -vE '^(vendor/|graphify-out/)' | xargs wc -l | awk '$1>600 && $2!="total"' | sort -rn
```

Measured 2026-12-02. "Commits" is the number of commits touching the file in the last three months
(`git log --since=3.months --name-only`). The older register is [docs/size-debt.md](docs/size-debt.md); its
line counts are from before 2026-11-30 and have moved on (for example `walk.mjs` has grown from 4,351 to the
figure below), its reasoning has not.

| File | Lines | Commits | Kind |
|---|---:|---:|---|
| `typelab/built/node-editor.js` | 12,813 | 1 | generated |
| `scripts/walk.mjs` | 5,811 | 163 | test driver |
| `src/App.tsx` | 2,603 | 302 | shell |
| `src/styles.css` | 1,875 | 173 | stylesheet |
| `src/locales/zh-Hant.ts` | 1,254 | 184 | string table |
| `src/locales/ja.ts` | 1,249 | 185 | string table |
| `src/components/BabylonObjectViewport.tsx` | 1,181 | 43 | view |
| `src/dental/editingMode.ts` | 1,006 | 48 | reducer and command table |
| `typelab/nodeGraph.mjs` | 965 | 1 | node graph model |
| `src/state/project.ts` | 949 | 49 | reducer and file codec |
| `src/state/project.test.ts` | 778 | 38 | tests |
| `typelab/dentureReviewLayers.ts` | 743 | 13 | review layers |
| `src/components/viewport/UnitObject.tsx` | 743 | 49 | view |
| `scripts/probe-dental-edges.ts` | 700 | 16 | one-off probe |
| `src/items/ItemsPage.test.tsx` | 638 | 35 | tests |

### Next cuts, for the files that matter most (size times churn)

Rule 1 applies to every cut below: count what the new module needs handed in against what it hands back. If the
two are close, it is a hub and the cut must not be taken. Measure first.

| File | Next cut | Take it when |
|---|---|---|
| `src/App.tsx` | Move one step's cases out of the `runCommand` switch into a hook of its own, the way `useRimDrawing` took Edit rim's. Do **not** move the `built` and `failedBuilds` maps: they would need about 12 values in for about 10 out, with 32 read sites. The pure `historyReducer` can move to `src/state/` beside `project.ts` for the sake of a test, not the line count | a change to one step's command has to read the cases of unrelated steps |
| `scripts/walk.mjs` | The locale walk (the last section, from `// ---- locale walk`) is a separate run (`npm run walk:locales`). Move it to `scripts/walk/` only after counting the page helpers it reads from the first section; the helpers themselves were measured as a hub in `docs/size-debt.md` | a second script needs the page helpers |
| `src/styles.css` | Cut along its existing `/* ---- ... ---- */` section banners into files under `src/styles/` (which already holds `layout.css` and `theme.css`), as `src/items/items.css` already did for the file list. Candidates: Support Edit Mode, the dental docks, the start screen | someone restyles one of those areas and has to scroll past the others |
| `src/locales/zh-Hant.ts`, `ja.ts` | None. They are string tables: length is content, and splitting makes a translator's job harder | never for size |
| `src/components/BabylonObjectViewport.tsx` | Nothing to cut yet: it is the renderer replacing `ObjectViewport.tsx`, and the file notes it imports all of `@babylonjs/core` until three.js is retired. When `ObjectViewport.tsx` is deleted, split overlay drawing (`useOverlaySlot`) from scene setup | three.js is retired, or a second viewport consumer appears |
| `src/dental/editingMode.ts` | Split `reduceDental` (the state machine) from the command table below it (the `always`/`never` predicates and the tool rows). The table reads the state types only, so its input is narrow | the command table gets a second consumer, or a routine change to a command makes you read the reducer |
| `src/state/project.ts` | Move the file codec (`serializeScene`, `deserializeScene`, the JSON replacer and reviver, `normalizeUnit` and the field normalisers, from `serializeScene` to the end) to `src/state/sceneCodec.ts`. `projectFile.ts` already consumes it. Check that `normalizeUnit` does not need the reducer's helpers before moving | `projectFile.ts` or another reader needs the codec without the reducer |
| `src/components/viewport/UnitObject.tsx` | One component with one prop interface (`UnitObjectProps`); cut per concern (picking, rim drawing, overlays) only after counting props shared between them | a second viewport (the Babylon one) needs the same concern |
| `typelab/dentureReviewLayers.ts` | The target comparison block (`targetStateOf` to `targetComparison`) is independent of layer drawing; move it beside `typelab/targetMatch.mjs`. The layer-lift constants stay with the layers | the comparison is needed outside the review page |

Grouped by reason, no cut owed now:

- **Generated:** `typelab/built/node-editor.js`. Fix the source in `typelab/nodeEditor/`, rebuild.
- **String tables:** the two locale files above.
- **Tests:** `src/state/project.test.ts` (grows with `project.ts`; split with it), `src/items/ItemsPage.test.tsx`.
- **One-off probes:** `scripts/probe-dental-edges.ts` (kept because it cost a day to derive; the dental rules
  cite it).
- **Model of the node graph:** `typelab/nodeGraph.mjs` is mostly constant tables and small pure functions, one
  commit in three months; leave it until the node kinds change.

## Known rough edges

Only ones recorded in this repo's docs. Each has the reason it was not taken.

- **`App.tsx` stays one large component.** Reason (`docs/size-debt.md`): the `built` and `failedBuilds` maps
  cannot leave without making a hub. The real fix is one reducer per area, a redesign with its own plan.
- **CI runs on milestones only.** Owner's decision, 2026-11-02. If an audit flags it, ask the owner; do not
  change the trigger.
- **The gate cannot be fully run on a machine without the real scans.** `gate:tier` names the test blocks that
  were skipped, so the silence is visible; absence does not fail it.
- **Two renderers during the migration** (`ObjectViewport.tsx` three.js, `BabylonObjectViewport.tsx` Babylon;
  `src/ui/renderer.ts` picks). Three.js is allowed only in `src/components/` (`src/threeBoundary.test.ts`) so
  the rules can move.
- **Some documents describe plans.** `docs/ORIENT-NODES.md` is mostly planned, not built; its status is at the
  top. `docs/PLAN.md` is the one forward-looking document.

## Decisions

> Doc scope decided 2026-12-02 (owner: "easy for human coding without reliant on ai"). Fable (decider) and
> Codex (second opinion) voted. Data/fixture/asset folders: one provenance README at the parent, no per-file
> map — Fable (b), Codex (a: per-file map); Fable's call taken. Third-party code: one parent entry with upstream
> and version — Fable (b), Codex (a). vendor/ copies: documented in the consumer, maps stay at the source —
> both (b). Large-file debt: every file listed, written next cuts for the top files, the rest grouped by
> reason — Fable (b), Codex (a: a cut per file). Docs added only as new files where someone else's
> uncommitted work is in the tree — both (a).

## Pending pointer edits

None. `CLAUDE.md` and `AGENTS.md` were clean when this was written. They keep the AI-tool rules (graphify,
CGC, the Type Lab fit); the human-facing rules above are also here.
