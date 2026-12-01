<div align="center">

# mixoDental

**Free resin 3D-print supports, made in your browser.**
Drop in a model, get print-ready SLA / MSLA / DLP supports in seconds, fine-tune them by hand, and export an STL for your slicer. Nothing to install and no account needed. Your files never leave your computer.

### [▶ Open mixoDental](https://mixocreative.github.io/mixodental/)

English · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md)

![mixoDental: a knot model with automatic resin supports and a raft](docs/images/editor.png)

</div>

---

## Quick start for humans

mixoDental is a browser app that generates and edits resin 3D-print supports, with a dental mode for aligners and
dentures. It runs on your machine only. **Maintainers: read [MAINTAINING.md](MAINTAINING.md) for the gate you run
before a push, the large-file debt and the traps.**

**Prerequisites** (versions this was checked with, 2026-12-02): Windows 11 with PowerShell 7, Node.js 22.15 and npm
11.19. Nothing else is needed to build and test: the geometry engine is committed as built under `vendor/`. The
browser walk also needs a Playwright Chromium (`npx playwright-core install chromium`, once). A few scripts use
Python 3 (translation helpers, art tools); Python is not needed for the commands below.

```powershell
npm install        # once
npm run dev        # editor at http://localhost:5173/mixodental/
npm test           # about 3 minutes; the whole Vitest suite
npm run build      # about 30 s; type-check and production build into dist/
npm run vendor:check   # under 1 s; the vendored engine matches its recorded hashes
```

`npm run walk` is the browser check and takes about an hour; it is part of the gate in
[MAINTAINING.md](MAINTAINING.md#run-the-gate).

**`vendor/mixo-geocore/` is generated; never edit it.** It is the geometry engine (Rust compiled to wasm, plus
TypeScript) from the separate `mixo-geocore` repo, copied in by `npm run vendor:geometry` and checked by
`npm run vendor:check`. A fix goes into `mixo-geocore` and is re-vendored. The maps of that code are the READMEs
in `mixo-geocore`.

**Where to look first**

| Path | Why |
|---|---|
| [src/README.md](src/README.md) | the map of the source, and the architecture guard tests |
| [docs/STEPS.md](docs/STEPS.md) | find the file behind any screen or button |
| `src/App.tsx` | the application shell and every button's press (`runCommand`) |
| [src/dental/README.md](src/dental/README.md) | the aligner flow, step by step |
| [src/components/README.md](src/components/README.md) | the view layer and how to add a type |
| [scripts/README.md](scripts/README.md) | the gate's steps, the walk and the probes |
| [typelab/README.md](typelab/README.md) | the Type Lab: prove a rule or a type outside the app |
| [docs/README.md](docs/README.md) | the design notes, records and plans |
| [docs/PLAN.md](docs/PLAN.md) | what is next |

**Files at the repo root**

| Entry | What it is |
|---|---|
| `index.html`, `kit.html` | the app's page, and the designer's style book page (dev server only) |
| `vite.config.ts`, `vite.editor.config.ts`, `tsconfig.json` | the app build, the Type Lab node-editor build (`npm run review:editor`), TypeScript settings |
| `package.json`, `package-lock.json` | scripts and dependencies |
| `DESIGN.md` | the visual design system |
| `TERMS.md`, `TERMS.zh-Hant.md` | the terms of use shown in the app |
| `README.ja.md`, `README.zh-Hant.md` | this page in Japanese and Traditional Chinese |
| `CLAUDE.md`, `AGENTS.md`, `.claude/` | rules for AI coding tools; the human-facing parts are in MAINTAINING.md |
| `graphify-out/`, `.cgcignore` | the optional code-map of the graphify tool, rewritten whole on each build; the ignore list of another code-graph tool |
| `.gitignore`, `.gitattributes` | git settings (`samples/`, `dist/`, `artefacts/` and similar are ignored) |
| `src/`, `tools/`, `scripts/`, `typelab/`, `types/`, `public/`, `docs/` | code, Blender reference scripts, scripts, Type Lab, type declarations, static files, documents |
| `dist/`, `walk-out/`, `samples/`, `node_modules/`, `artefacts/` | generated or private and git-ignored (`samples/` holds patient scans; a few older evidence files under `artefacts/` were committed before it was ignored) |

---

## Why mixoDental

- **Works anywhere.** It runs in the browser on Windows, macOS, Linux, ChromeOS, tablets and phones. Open the link and start. It needs WebGL2 and module workers, which sets the floor at **Chrome and Edge 93, Firefox 114, Safari 15.4** — declared in `package.json`'s `browserslist` and `vite.config.ts`'s `build.target`, and kept honest by `src/browserFloor.test.ts`. A browser below it is told so on the first screen; before 2026-11-12 it was shown a blank page instead.
- **Private by design.** Models are read and processed on your device. Nothing is uploaded, and there is no sign-up and no analytics.
- **Proven geometry.** The support generator matches the Blender SLASG / Resin UV support system, and is checked against real Blender output down to the bit.
- **Fast on big models.** Heavy work runs in background workers, so the editor stays smooth, and every long task shows a progress bar.
- **Free.** No watermark and no paywalled features.

## Features

### Aligner supports (preview)
- Pick **Aligner supports** on the start screen, choose the aligner type, and drop the STL.
- The aligner is turned into print position by itself; a scan of tilts picks a **print angle** with no resin traps, no long gaps and no support crossing the aligner, and shows the stable range.
- Support tips are placed **evenly along the trim edge** and the central opening, on faces a support can reach from below. **Paint**, **Erase**, **Add** and **Select** adjust them (keys P, E, A, S).
- Step 3 builds straight columns with cross-braces and a raft, checks the finished supports against the aligner, and repairs or leaves out any that would cut through it.
- Not clinically validated: check every result before printing.

### Several files at once
- Drop a whole case — upper and lower, or a tray of models — and choose what you are making once,
  for all of them.
- Every file becomes a row with its own small picture, its own triangle count and size, and its own
  two answers: whether the **mesh** is sound, and which way **up** it is. Upper and lower arches
  orient differently, so one answer imposed on the list would be wrong for half of it.
- A file that could not be read is a row too, named, rather than a message that scrolls away.
- Beside the list, a rail of **Orient / Rim / Area / Supports** shows what is done and what is next.
  A tool you cannot use yet is greyed **and says what to do first**; one whose work is still being
  made says so instead of looking broken.

### Automatic supports
- One click places supports on **downward faces**, **islands** (lowest points that would print in mid-air) and **overhang edges**.
- **Light, Middle and Heavy presets**, or full custom control of spacing, overhang angle (50° by default), ridge angle, lift height, pillar diameter and more.
- **Tree supports** that branch and merge to save resin and peel force.
- A **raft** that follows the model outline, with flared walls and an object letter. **Roof** and **Cage** modes are also available.
- Several models on one plate. Each model is its own object, with supports that move and rotate with it.

### Contact tips that print well and snap off clean
- **Cone point by default**: a 0.2 mm tip that widens to the pillar, so contact marks stay small.
- Tip section can be **Round**, **Square** or **Cross**, and the profile **Tapered** or **Straight**. Contact shape is **None** or **Sphere**.
- Adjustable **penetration**, so tips sink into the model and fuse during the print instead of letting go.

### Support Edit Mode
![Support Edit Mode: red frame, key hints and a Done button](docs/images/edit-mode.png)

- Enter the mode, then **click** to add a support or **right-click** to remove one. A ghost preview shows what will happen before you click.
- A red frame and badge make it obvious you are editing. Press **Done** or **Esc** to leave, and Tab toggles the mode.
- Full **undo / redo**. Manual edits survive regeneration, and **Clear manual edits** puts everything back to automatic.

### Check for unsupported spots
Scans the model for islands and overhangs that no support reaches and lists each one. **Show** flies the camera to the spot, and **Fix** opens Support Edit Mode there so you can add what is missing.

### Import and export
- Import **STL**, **GLB** and **glTF**. STL is read Z-up, the same as your slicer.
- Export **STL**: the active object or each object, with or without the model, or the whole plate in one file.
- The exported file loads straight into common resin slicers.

### Phone, tablet and three languages

| Phone | 日本語 |
|---|---|
| <img src="docs/images/phone.png" alt="mixoDental on a phone" width="260"> | <img src="docs/images/japanese.png" alt="mixoDental in Japanese" width="520"> |

The interface picks up your browser language and remembers your choice. Switch between **English**, **繁體中文** and **日本語** at any time.

## How to use it

1. Open **[mixocreative.github.io/mixodental](https://mixocreative.github.io/mixodental/)**.
2. Choose **Aligner supports** (and follow Steps 1 to 3), or **Any model** and drop your STL, GLB or glTF onto **Import models**. Dropping **several files** opens the list instead, where each one keeps its own state.
3. Move or rotate the model into print orientation.
4. Press **Generate supports**, then pick a preset or tune the settings.
5. Optional: run **Check for unsupported spots**, or fix things by hand in **Support Edit Mode**.
6. **Export** an STL and slice it as usual.

## For developers

Designers: start with [docs/designer-guide.md](docs/designer-guide.md); open UI work is in [docs/handoff-records.md#ui-handoff](docs/handoff-records.md#ui-handoff).

React, Three.js (react-three-fiber), TypeScript, Vite and Web Workers, with three-mesh-bvh for picking.

```bash
npm install
npm run dev      # local editor at http://localhost:5173/mixodental/
npm test         # Vitest suite, including the Blender parity tests
npm run build    # type-check and production build into dist/
```

**One gate, and the receipt it leaves.** `npm run gate` runs types, the vendor check, the suite,
duplicates, screens, the build, the engine smoke, `gate:nogl`, `gate:real` and `gate:tier` in one
command, writes
each step's own log and a receipt to `artefacts/gate/<sha>.json` — HEAD's sha, every exit code, the
counts, **whether the tree was dirty**, and the two things it did NOT run and why — then prints the
line to paste into `docs/HANDOFF.md`. `npm run gate -- --list` names the steps without running them.
It exists because nothing outside the person running it could tell a gated revision from an ungated
one; `artefacts/` is git-ignored, so the handoff line is what travels. It does not run the walk
(half an hour, and nothing else may run beside it) or `npm run fonts` (which rewrites the subset
faces — a gate must not change the tree it gates).

**Real-scan gate (local only, never CI).** `npm run gate:real` runs every local real scan (dentures, aligners, multi-part files and every other `samples/<category>/` folder, `-sup` files skipped, one scan at a time) through the folder-review batch and compares tips placed and left out, tips by source, unresolved islands, print angle, verdict and the SHA-256 of every GLB and peel file with `scripts/baselines/real-scan-baseline.json`. It exits non-zero on any difference; `-- --kinds denture,aligner,multipart` runs a subset; `-- --update` writes a new baseline (only when a change is meant, and say so in the commit). Required after any engine change, including every `vendor:geometry` bump. It is too slow for `npm test`. **A run that found no scans at all FAILS** (MIXO-07): a gate that looked at nothing must not exit 0, so a machine that is meant not to have the scans passes `-- --allow-no-scans`, and the word is then NOT RUN, never PASS. A partly present fixture set also fails, by name, because an in-scope baseline case that did not run counts as a difference. The baseline holds numbers and hashes only, keyed by kind plus a truncated hash of the scan's bytes (no file names).

**Real-scan test tier (`npm run gate:tier`).** Seven `describe.skipIf` blocks hold the only proofs that
run against real patient scans, and they disappear silently on a machine without the fixtures — vitest
prints a bare "N skipped" and the receipt counts passes only, so the machine that verified least reads
like the one that verified most (MIXO-08). This names the count and every block it could not run, and
it is a gate step so the number lands in the receipt and the handoff line. Absence does not fail it;
an unregistered `skipIf` block does, because that is the silence coming back.

CI (`.github/workflows/ci.yml`) runs on **milestones only, by decision** (owner, 2026-11-02): push a tag `milestone-<name>`, or run it by hand from Actions → CI → Run workflow. **A push to `main` runs nothing at all** — no run appears and none fails, which is working as designed, not a broken trigger; every day-to-day push is checked locally with the full set instead (`npm run gate`, then `npm run walk`). When CI does run it does Rust tests, app tests, the production build and the browser walk, and the GitHub Pages deploy waits on the tests and the walk both passing. Dependabot (`.github/dependabot.yml`) opens one pull request a month when a CI action has a new version.

### Browser walk

```bash
npm run gate     # every check below except the walk, then a receipt under artefacts/gate/
npm run walk     # about 10 minutes, exit code 1 on any FAIL
```

```bash
npm run screens  # a few seconds, writes .stitch/screens/*.html
```

`scripts/step-screens.mjs` renders every dental step x state to a standalone HTML file from **fake data**: the real components and the real stylesheets, with no model, no engine, no dev server and **no patient scan**. A clinic's scan never leaves the machine, so these are the screens that are safe to look at, to capture and to upload to a design tool. Run it through `vite-node` (the npm script does), because it resolves the engine aliases and compiles the .tsx the way the app does.

`scripts/walk.mjs` starts Vite itself on a free port (from 5260, strict), drives headless Chromium with `playwright-core` through the editor on `scripts/fixtures/knot.stl`, prints one PASS or FAIL line per check with its numbers, and always stops Vite. No AI is involved. It needs a Chromium that Playwright installed; if it says none was found, run `npx playwright-core install chromium` once (the script never downloads anything).

It checks that: Generate gives the same automatic count and Drag over strokes give fixed selection counts (Delete and Undo included, and a stroke from Bottom view); a zone painted where columns land removes those supports from the count and from the drawn mesh together; the exported supports-only STL has as many triangles as the build on screen after a zone and a Delete; a right-click remove followed by an add at the same spot keeps the manual support through Undo and Redo; per-support Point Ø, a changed default, Reset and Undo behave; switching Select to Unselect mid-queue (CPU throttled) ends where the two steps one after the other do; Drag over pressed while the first build is still running says so; Terms opens and Escape closes it; and the console stays free of errors and warnings.

The counts are baselines measured at 1440x900 with software GL (`BASE` in the script). Update them in the same commit as any change that moves the generator or the brush on purpose.

Two rules that keep those numbers meaningful:

- **They are the BUILT supports, not the proposed ones.** A generate reports every contact the scatter proposed (1194 on this fixture) and then settles on the supports the mesh actually built (429). The driver's `counts()` waits for the number to stop moving, so a baseline is never read from the moment in between.
- **The walk drives every control by its `data-ui` name**, never by a CSS class or the words on screen, and it fits the view before any gesture given as a fraction of the canvas. Rename a class or restyle a label and the walk is unaffected.

Never edit a source file while the walk runs: the dev server hot-reloads the page under it and the run dies with "Execution context was destroyed".


| Path | What lives there |
|---|---|
| `src/core/` | Portable support core (no React/three/DOM): `supports/` settings and presets, support mesh, tree topology, raft; `analysis/` placement (downward faces, islands, edges), clean-room nearest-point, merge-by-distance and vertex-normal modules (Task 10), support check; shared `vec3` and conventions. See [src/core/README.md](src/core/README.md) |
| `src/editing/` | Portable editing rules (keys, view framing) |
| `src/supports/` | App glue on top of the core: per-unit supports, selection commands, STL export |
| `src/workers/` | Mesh (preview and export), analysis pool and import workers, each with a typed client |
| `src/components/` | Viewport, settings panel, job activity list (background work with progress and Cancel), undo toast |
| `tools/blender-parity/` | Headless Blender scripts that record the reference data the tests compare against |
| `typelab/` | **Type Lab** (formerly `benchwork/` + `dentalwork/batch-review/`): make and prove a type outside the app - the review page (`npm run review`), its command line (`npm run typelab`, [manual](typelab/CLI.md)) and the scan runners. Results go to its git-ignored `output/`. See [typelab/README.md](typelab/README.md) |
| `samples/` | The real scans the Type Lab and `gate:real` run on (git-ignored, patient data) and the naming rule for a scan's supported target, `<scan>-sup`. See [samples/README.md](samples/README.md) |
| `docs/dental/` | How dental support works: plain-language, the algorithm, the wasm geometry notes (formerly `dentalwork/`) |
| `docs/` | Design notes: [Blender parity](docs/BLENDER_PARITY.md), [SLASG node logic](docs/SLASG_NODE_LOGIC.md), [handoff](docs/HANDOFF.md) |

## License

Copyright © 2026 mixocreative. All rights reserved. The code is public to read, but copying, modifying, redistributing, hosting or any commercial use requires written permission. You are free to use the [hosted app](https://mixocreative.github.io/mixodental/) for your own prints, and the files you export are yours. See [LICENSE](LICENSE).

## Feedback

Found a model that supports badly, or want a feature? [Open an issue](https://github.com/mixocreative/mixodental/issues) and attach the file if you can. A ⭐ helps other resin printers find the project.

---

<sub>Keywords: resin 3D printing, SLA supports, MSLA, DLP, LCD resin printer, auto supports, tree supports, support generator, STL support editor, free resin slicer companion, browser 3D print prep, Elegoo, Anycubic, Phrozen, Formlabs, miniatures, tabletop, jewelry.</sub>
