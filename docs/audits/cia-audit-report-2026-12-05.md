# cia — Code Integrity Audit of mixoDental, 2026-12-05

**Tier: Screen. Mode: audit, with fixes. Scope: the whole repository at `9bbd40c8`.** The run concentrates on what changed
since the last audit (`cia-audit-report.md`, 2026-11-21, at `7e8ae9f`): rounds 37–42, which brought the card stages,
Rim as Step 1, the Edit supports tools, the add outcome and the tip drag, and the 2026-12-05 splits. The UX sweep
(`cia-ux`, four lenses) ran as the companion and its register is `docs/UX-SWEEP-2026-12-05.md`. Runtime evidence:
the full local gate, run twice (on `9bbd40c8` before the fixes, and on the fixed tree), and my own walk in the
preview pane, using real input on the reference aligner scan.

**Primary quantity:** the plate's work held in memory: the models, their supports, and the dental area and rim. It
leaves the browser as exported STL and as the `.mixodental` project file. There is no server and no autosave, so
work that a screen drops without asking is lost work.

**The wiring question for this system** (`wiring-walk.md` §1): *the operator has drawn a rim, placed supports or
dragged a tip, and the next press (an x, a second door, a second click) changes or drops that work: who finds out,
and when?* Two of the doors answered "nobody" (MD-05, MD-06) and are fixed. A tip move and a second Add still
announce work before the build has decided it (MD-07, MD-08).

## For the owner — five lines

1. **Your files and exports are as safe as on 21 November.** The gate on today's code passes every check, and the two fixes
   from the last audit (save on Firefox/Safari, the outside-request detector) still hold.
2. **Two ways of losing work without a question are closed today.** "Adjust this model" in the enlarged view sent an Any model
   into the aligner steps (MD-05). The x on Rim, Step 1, dropped a drawn rim while saying "Progress kept" (MD-06).
3. **Fixed in the follow-up the same day:** a tip move now says "Moving the support…" and waits for its build (MD-07); every Add
   keeps its own answer (MD-08); Rim, Step 1 names Next and Back, the keys it draws (MD-09). See "Follow-up" below.
4. **Fixed in the second follow-up ("Fix everything possible"):** MD-10 (a failed denture scan no longer promises a wait), and the
   two left from 21 November: MD-02 (an empty denture export is refused through the export gate) and MD-03 (Save during an open
   says to wait). All 16 UX candidates in `docs/UX-SWEEP-2026-12-05.md` now have an outcome: 14 fixed, A2 refuted, and D7 accepted with a reason.
   Done in Edit now marks a card as reviewed (D1). Nothing from this audit is open.

---

## ROUTE and LEADS (X0, pasted verbatim)

```
ROUTE tools/route.py 1 · root S:/ai/mixodental · 836 source files / 111908 lines · 7.4 s · skipped dirs: .git, __pycache__, dist, graphify-out, node_modules, vendor
SURFACE page=24 (index.html:1 `template file` , kit.html:1 `template file`) · cli=4 (artefacts/2026-11-11-screen/verify-exported-stl.py:52 `sys.argv` , scripts/extract-sup-contacts.py:496 `sys.argv`) · http routes=0, form targets=25 (scripts/geometry_wasm_full_import.py:23 `fetch('/mixodental/reference-aligner.stl'` — no handler in tree) · server=package.json:10 `scripts.dev`
  → load surface-map.md §3, journey-map.md §2; browser-walks.md §12 by CLI/API observers (rendering walk possible)
STATE enums=37 (scripts/check-no-duplicates.mjs:66 supports|workers|state|dental) · renderers for 0 of 4 (none found)  → design-tools.md §4; S16/S22 lead, not a finding
GRAPH files=836 lines=111908 packages=5 cross-imports=3 (scripts<->src scripts/export-hashes.ts:11) · signals held 2 of 2 scanned, 4 judged by hand (code-graph-tools.md §1: any 2 of 6) → code graph · if a graph (§2, one graph per question): code relationships → graphify explain/path (cgc not on PATH; §3.1: probe it by full path or its MCP tools first, and it comes first if it answers); architecture → graphify after `graphify update .` (graphify-out/ is stale) · graphify-out/: stale · graphify: PATH · cgc: not on PATH
DESIGN top-level modules=5 · ui framework=package-lock.json:13 `react`  → design-tools.md §1–§3
COMMERCE none (criteria 1–4 of SKILL §0.3: payment dep no · orders/cart/products schema no · /checkout|/cart route no · commerce framework no)
MEDICAL DESIGN.md:1 `# Design System: mixoDental`  → companion-skills.md meddev row · AI none (§0.10 off: no LLM dep, no prompt dir)
BINDINGS tests=313 files (scripts/dental-reference/test_compare_supported.py, unittest, vitest) · runner config=none · ci=.github/workflows/ci.yml · lockfile=package-lock.json · linter config=none · .env=none .env.example=none · docs: none · handoff=docs/handoff/ · gap-register=none · contract files=AGENTS.md, CLAUDE.md, README.md  → §0.5 resolves the commands from these
COMPANIONS installed: impeccable, mixo-app-style, kubai-icons, cia-ux, stitch, meddev-iec-62366-usability, meddev-iso-14971, meddev-state-machines, meddev-traceability, fmea-analysis, rcca-master, five-whys-analysis, fishbone-diagram, fault-tree-analysis, trade-study-analysis, kepner-tregoe-analysis, egm:egm-draft, egm:egm-review, token-economy-delegation, pstack:thermo-nuclear-code-quality-review, security-review, gemini, skills-hub · other skills 166 · CLIs: graphify, gh, docker, npx, playwright, stitch, codex, claude · missing: design:accessibility-review, design:ux-copy  → companion-skills.md §3
UNKNOWN not scanned: callers outside the tree (cron, systemd, CI of another repo), dynamic route registration, templates outside *.html/*.jinja/*.twig/*.tpl/*.vue/*.svelte  (evidence.md §E5 boundary)
```

```
LEADS (tools/sweep_leads.py, X0) - leads, never verdicts; each gets a finding or a reason on its sweep line
S13 no caller in tree: none
S21 process-wide state written in a test, no restore seen: none
boundary: Python by syntax tree, JS/TS by pattern; callers outside the tree, decorator or entry-point registration, and restores in shared fixtures are not seen (evidence.md §E5)
```

The run's first LEADS pass, on `9bbd40c8`, listed one lead: `S13 no caller in tree: typelab/dentureReviewLayers.ts:271 displayedMatrix`.
It is answered on the S13 line below: dead since `652c93fd`, deleted this run. The pass pasted above was taken after the deletion.

Overrides against the block: `scripts/geometry_wasm_full_import.py:23` fetches from the dev server's public folder, which is not a
route of this app. The renderer binding is still three.js by default, and Babylon is opt-in (`src/App.tsx`, `readRenderer()`).
`graphify-out/` reads stale because this run changed code. It is rebuilt before the push.

**Discovery.** Project: mixoDental. Handoff context: `docs/handoff/` and the project memory handoff (item 101: the 12-05 splits,
pushed, gate green with walk 233 + 2). Test runner: vitest (`npm test`). Full gate: CLAUDE.md's six commands, run as
`gate38.sh` with one log per step. Analyser: `tsc` with `noUnusedLocals` inside `npm run build`. Dependency audit: `npm audit`.
Commerce evidence: none. Known open gaps loaded: the 2026-11-21 report (MD-02, MD-03 open) and `docs/size-debt.md`. Project
overrides: CI is milestones-only by owner decision, and the local gate is the gate.

---

## 2b — VSM map (changes since 2026-11-21 marked ★)

| Component (path) | System | Channels (producer → consumer) |
|---|---|---|
| `src/components/useImportFiles.ts`, `src/workers/*`, `src/core/plateLedger.ts` | 1 / 2 | file → import worker → scene; plate quota |
| `src/state/project.ts` ★ (split: `sceneNormalize.ts`, `projectEncoding.ts`), `src/state/history.ts` ★ | 3 / 2 | the authoritative scene; one undo step per command |
| `src/dental/editingMode.ts` ★ (split: `dentalSession.ts`, `dentalReducer.ts`, `dentalPredicates.ts`, `dentalCommands.ts`) | 2 / 3 | the dental session; which key exists in which step |
| `src/dental/rim/*` ★ (Rim as Step 1, round 39) | 1 | anchors → drawn rim → `dental/set` |
| `src/items/*` ★ (stage group, enlarge, stage doors) | 1 → operator | deck card → which screen opens |
| `src/supports/useSupportEdits.ts` ★, `src/supports/addOutcome.ts` ★, `src/supports/tipMove.ts` ★ | 1 | click → `manual/add` or move → build → status |
| `src/components/useSupportBuilds.ts`, `src/plate/buildViews.ts` | 1 / 2 | unit change → settled build (`leftOut` list) |
| `src/components/useSupportChecks.ts`, `src/components/problemText.ts` | 3* | build → Problems list |
| `src/autoGen/*`, `src/anyModel/*` ★ | 1 / 2 | deck card → orient → area → place, Any model lay flat |
| `src/components/useExport.ts` | 1 → 4 | scene → per-file build → gate → browser download |
| `src/components/useProjectFile.ts`, `src/state/projectFile.ts` | 1 ↔ 4 | scene ↔ `.mixodental` |
| `src/rescue.ts`, `AppBoundary`, `beforeunload` (`useProjectFile.ts:50`) | 5 | crash → save offer; dirty scene → leave prompt |
| `src/components/ObjectViewport.tsx` / `BabylonObjectViewport.tsx` ★ (`viewportScene.ts`) | 1 | two implementations of one viewport contract |
| `vendor/mixo-geocore` | 4 | the engine, hash-checked by `vendor:check` |
| unit suite (316 files), `scripts/walk.mjs` (EXPECTED_CHECKS 235), `step-screens`, `perf:check` ★, `commits:check` ★ | 3* | code → its rules |
| `.github/workflows/ci.yml` | 3* | milestone tags only (owner decision) |
| the browser (downloads, File System Access, WebGL2, workers) | 4 | the target environment |
| `README.md` promises | 5 | "Your files never leave your computer" |

## 2a — Sweeps S1–S24

**S1** — swept the new paths, 0 findings. Sites: `src/supports/useSupportEdits.ts:98` (the add writes `pending` and its id),
`src/App.tsx:786` (the outcome effect reads `built` and `scene.units` from the render, not a stale copy). Quoted:
`const build = built.get(added.unitId);` (`src/App.tsx:789`).

**S2** — highest-value site: two edits racing one build. The add-outcome slot is single (`src/App.tsx:338`), so a second Add
within the build's ~5 s replaces the first add's outcome: **MD-08**. Concurrency probe: the gate's `q1` (two drops on one plate
quota admit exactly one), on the fixed tree. Quoted: `setAdded((current) => ({ unitId, point: contact.position, normal: contact.normal, seq: (current?.seq ?? 0) + 1, pending: true, contactId: contact.id }));`
(`src/supports/useSupportEdits.ts:98`).

**S3** — catch sites on primary paths re-read: `src/components/useExport.ts:102`, `:142`, `:228`; `src/state/projectFile.ts:32`,
`:44`, `:89`; `src/components/useProjectFile.ts:100`; `src/workers/projectClient.ts:27`. 0 new findings. Quoted:
`setStatusMessage(isAbort(error) ? SAVE_CANCELLED : saveFailure(error, name));` (`src/components/useProjectFile.ts:101`).

**S4** — boundaries unchanged since 11-21 (STL, glTF, project file). 0 findings. glTF field semantics are still UNVERIFIED.

**S5** — guards on the new keys: `isRimStep` gates Back's ask (`src/App.tsx:1429`). Before this run the x did not consult it
(**MD-06**, fixed). Quoted: `if (atRimStep && unit?.rimDraft && !unit.rimDraftSeeded) return setRimBackAsk(true);`.

**S6** — TODO/FIXME over `src/`: 1 hit, `src/components/BrandLogo.tsx:5` (cosmetic, recorded on 11-21). 0 new.

**S7** — skips: unit 1 skipped (the known fixture skip, `w2-test.log`); walk 2 skipped by design (u8/u8b), counted into
EXPECTED_CHECKS 235.

**S8** — tests added this run: 2. `src/items/ItemsPage.test.tsx` "the enlarged card" and `src/commandWiring.test.ts` "leaving Rim
as Step 1". Each was run with its fix removed and failed (`Tests 1 failed | 43 passed (44)` and `Tests 1 failed | 5 passed (6)`),
then passed with it (`44 passed`, `6 passed`).

**S9** — renames since 11-21: "Done" became "Next" on Rim as Step 1 (round 39). The old name survives in the step's own words:
**MD-09**. Quoted: `'Click along the rim to place points; they land on the model. Close the loop, then press Done. Drag off the model to turn the view.'`
(`src/dental/editingMode.ts:69`).

**S10** — probes before claims: `git status` clean at `9bbd40c8`. `gh run list` shows the last CI run 43603544738 (a5c9f1db, success)
and none on HEAD (owner decision). The preview tab title was read ("mixoDental") before any screen claim (two vite projects share :5173).

**S11** — ingress unchanged since 11-21; 0 findings. Quoted: `if (file.version > PROJECT_VERSION) throw new ProjectFileError('newer', ...`
(`src/state/projectFile.ts`).

**S12** — the build that answers an add: `addOutcome` waits until a build that was asked for the id lands (`src/supports/addOutcome.ts:39`).
A move keeps the id of a manual tip, so an old build already "answers" it. This is why MD-07's fix needs the position, not only the id.

**S13** — the lead `typelab/dentureReviewLayers.ts:271` `displayedMatrix` had no caller in the tree. `git log -S` shows its last
caller removed in `652c93fd` (target comparison moved). Deleted this run, with its two now-unused imports (`three`, `JobTransform`);
the re-run of `sweep_leads.py` reads "none". Below LOW (typelab tool, not shipped).

**S14** — whole repository at Screen depth, weighted to rounds 37–42. Not walked by me: the denture flow, Babylon at HEAD (the walk
drives three.js), `benchwork/`, vendor internals.

**S15** — four-corner table below: 1 flow (a hand edit of supports to its build) × 5 states. 2 disagreements (MD-07, MD-08).

**S16** — unattended states: a hand-added or moved support that the build left out. On an aligner, Edit supports lists it
("not built", `src/App.tsx:1905`). On an Any model, the "Supports left out" Problems entry needs a check to have run on that unit
(lead A4 in the UX register, UNVERIFIED).

**S17** — off-system decision point: the build worker's `leftOut` list, read as the source of truth for what was built. 0 new findings.

**S18** — re-walks triggered this run: 1. MD-07 is the class the 12-02 Add fix closed (a status said before the build), and Move
was the sibling left on the old pattern.

**S19** — browser floor unchanged (`README.md`). Host capability crossed with today's findings: none depend on the engine.

**S20** — detectors: unit suite, build/tsc, walk (asserts EXPECTED_CHECKS 235), screens, vendor check, `perf:check` (new: fails past
2× the saved time), `commits:check` (new: every pushed commit builds alone), CI on milestones. 0 findings. Quoted: `const EXPECTED_CHECKS = 235;`
(`scripts/walk.mjs:6046`).

**S21** — 2355 unit tests (1 skipped), 235 walk checks. Vacuous-pass check on the two new guards: both were seen failing without
their fix (S8). The LEADS line "S21 … no restore seen: none" is confirmed. The outside-request detector (MD-04) still carries its
positive check `h0`. 0 new.

**S22** — screens reported on, each rendered by me at 800×434 in the preview pane: the deck with one Any model card, the enlarged
card, Print angle 2/4, Rim 1/4 (detected rim and drawing), and the Back ask on the x. Findings: MD-05, MD-06, MD-09.

**S23** — arrivals × perturbations on the edit-to-build flow, table below. 1 UNHANDLED cell (a second add during a pending build: MD-08).

**S24** — boundaries unchanged since 11-21 (STL import/export, project file, worker protocols). Dependency boundary: `npm audit`
reports 1 critical, `cross-spawn` 7.0.6 under `@react-three/drei@9.122.0 → cross-env@7.0.3` (GHSA-ghv9-86vm-4v8m,
GHSA-m6qr-m48x-3xhh; fixed only in cross-spawn 8). Nothing in the shipped code, `scripts/` or `package.json` calls `cross-env` or
`cross-spawn`, so it is not reachable at runtime. INFORMATIONAL, recorded, not overridden.

### S15 — four-corner table (hand edit of supports)

| State | Operator sees | Status line says | Scene holds | Build (`leftOut`) |
|---|---|---|---|---|
| Add, build pending | held ring | "Adding a support…" | the manual tip | not yet |
| Add, built | support drawn | "Support added." | the tip | built |
| Add, left out | no support; "not built" row | the reason sentence | the tip | left out, named |
| Second Add while the first is pending | one ring (the second) | about the second only | both tips | first may be left out, said only in the list (MD-08) |
| Move, any outcome | support at the new spot or none | "Support moved." at once | the moved tip | may be left out, never said on the status line (MD-07) |

S15 — walked 1 flow × 5 states; 2 disagreements, 0 unanswerable. · runtime: the gate's `x8b` (one Add said only once its build
lands) and `x8c` (a left-out hand support listed and removed) stand as the state-delta ladder on this flow. My own ladder was
the Rim drawing: anchors 0 → 2 → x → ask → Keep drawing → still 2 (screen read each time).

### S23 — arrivals × perturbations (edit → build)

| Arrival | Duplicate | Out of order | Late | Missing | Malformed |
|---|---|---|---|---|---|
| build reply for an Add | second Add replaces the first's outcome: UNHANDLED (MD-08) | `addOutcome` ignores a build not asked for the id | waits (`'waiting'`) | a failed build closes the ring (`'failed'`) | n/a |
| build reply for a Move | n/a | an old build already contains a moved manual id: UNHANDLED (MD-07) | not awaited | not awaited | n/a |

---

## Findings

### MD-05 — MEDIUM — the enlarged card's Open sent an Any model into the aligner steps (FIXED)
- Confidence: CONFIRMED on screen · VSM 1 → operator · Domain: UI/UX, state · Class: second door unguarded (S22, S23) · Layer L2 ·
  Boundary: `CardEnlarge` `onOpen` → `App.startItem`.
- Invariant: an Any model opens only the plain editor, from every door (round 23, `openStage` and `onAnyOpen` already hold it).
- Evidence: `src/items/ItemsPage.tsx:409` called `onStart(enlarged)` for every card. `startItem` (`src/App.tsx:1583`) has no Any
  model branch; `openStage` (`src/App.tsx:1695`) does. On screen: Any model card → magnifier → "Adjust this model" → "Print angle · 2/4,
  Review the orientation. Turn the aligner…".
- Failure scenario: an Any model with supports opened this way is re-oriented by Step 1, and a re-orient drops supports. That last
  step was read in the code, not walked: hence MEDIUM, not HIGH.
- Fix (applied): the enlarge's Open routes an Any model to `onAnyOpen`, the card's own key. Verified on screen: it now opens the plain
  editor. Guard: `src/items/ItemsPage.test.tsx` "the enlarged card", seen failing without the fix.
- Extended after the cold review (Fable, 2026-12-05): a card with **no type** took the same `onStart` path, opened under the
  default type, and App's effect then recorded that type as the operator's answer. The enlarged view now asks `openDoorOf`
  (`src/items/rowPurpose.ts`), the rule the card's own keys follow, and draws no Open key when there is no way in. Verified on
  screen (untyped card: Close only). Guards: `src/items/rowPurpose.test.ts` "the way a card opens" and `ItemsPage.test.tsx`
  "draws no way in when it is given none"; with both fixes removed, exactly those two failed.

### MD-06 — MEDIUM — the x on Rim, Step 1 dropped a drawn rim without asking, and said "Progress kept" (FIXED)
- Confidence: CONFIRMED (code path; the fixed behaviour seen on screen) · VSM 1 → 5 · Domain: UI/UX · Class: an exit that keeps
  nothing while saying it keeps (S22, cia-ux D) · Layer L2 · Boundary: step card x → `closeStep` → `leaveFor`.
- Invariant: no exit drops the operator's own drawing without the question Back asks.
- Evidence: `src/App.tsx` `closeStep` (Prepare branch) called `leaveFor`, which runs `dispatch({ type: 'rim/clear', unitId })`, then
  says `'Progress kept in this session.'`. Back asks at `src/App.tsx:1429`.
- Fix (applied): the x asks the same question (`setRimBackAsk(true)`). Verified on screen: two anchors placed, x → "Go back to your
  files? The rim you drew is discarded… Keep drawing / Discard the drawing". Guard: `src/commandWiring.test.ts` "leaving Rim as
  Step 1", seen failing without the fix.
- Cold review (Fable + Codex, 2026-12-05): the guard reads the source text, not the screen; it stays that way and is named here.
  Two leads were written into the UX register rather than fixed: a denture's Prepare x may skip the question (D8b, CANDIDATE: a
  denture has no `rim` stage, so the gate does not reach it), and the discard leaves no status line (N1, the same as Back's).

### MD-07 — MEDIUM — a tip move says "Support moved." before its build has decided
- Confidence: CONFIRMED (code) · VSM 1 → operator · Domain: UI/UX · Class: a claim before the fact (S22, S18 sibling of the 12-02 fix)
  · Layer L2 · Boundary: `onMoveTip` → build worker → status line.
- Invariant: the status line says a support exists only once a build has made it (`src/supports/addOutcome.ts` header, owner's
  review 2026-12-02).
- Evidence: `src/supports/useSupportEdits.ts:167-168` sets `added` with no `pending` and says `'Support moved.'` at once. `moveCommands`
  (`src/supports/tipMove.ts`) deletes the old tip, so if the build leaves the moved one out, the support is gone with a line that says moved.
- Fix (not applied): set `pending: true` with the moved id and position, and have `addOutcome` wait for a build whose manual point
  with that id sits at that position (an id alone is not enough: a moved manual tip keeps its id). One new string ("Moving the
  support…") in three languages.
- **FIXED (follow-up, below).**

### MD-08 — LOW — a second Add during a pending build replaces the first add's answer
- Confidence: CONFIRMED (code) · VSM 1 · Domain: UI/UX, concurrency · Class: single slot for many arrivals (S2, S23) · Layer L2.
- Invariant: every Add gets its own answer, in the place the operator is looking.
- Evidence: one `added` slot (`src/App.tsx:338`), overwritten by `src/supports/useSupportEdits.ts:98`. The effect at `src/App.tsx:786`
  judges only `added.contactId`.
- Graded LOW: a left-out first add is still listed in Edit supports' "not built" row (`src/App.tsx:1905`, walk `x8c`).
- Fix (not applied): keep the pending ids in the slot and say the left-out sentence for any of them.
- **FIXED (follow-up, below).**

### MD-09 — LOW — Rim, Step 1 names keys that are not on that screen
- Confidence: CONFIRMED on screen · S9, S22 vocabulary · Layer L1.
- Invariant: a line names only controls the current screen draws.
- Evidence: `src/dental/rim/rimStepText.ts:109` "…or press Cancel." and `src/dental/editingMode.ts:69` "…then press Done." On screen
  (Rim 1/4), the keys are ← and Next.
- Fix (not applied, ten locale strings): Step 1 wording chosen by `isRimStep`. Written out in `docs/UX-SWEEP-2026-12-05.md`.
- **FIXED (follow-up, below).**

### Follow-up — 2026-12-05, the open items fixed (owner: "Review and fix all")

| Item | Fix | Guard (seen failing without the fix) | Screen |
|---|---|---|---|
| MD-07 | `onMoveTip` holds the edit (`kind: 'move'`, id AND position) and says "Moving the support…"; the line is chosen once a build has the id at that exact position | `src/supports/heldEdits.test.ts` (forcing the position compare true failed the 3 move tests); walk `a4s` | walk `a4s`: a move the build left out read "Moving the support…", then the left-out sentence |
| MD-08 | one `added` slot replaced by a list of held edits (`src/supports/heldEdits.ts`, pure); a left-out edit wins the line, else the newest made one | `heldEdits.test.ts` "a left-out first Add is said even after a second Add" | n/a (race; unit-tested) |
| MD-09 | Rim as Step 1 words chosen by `isRimStep`: the `dental-rim` status (`stepOne` on the gesture), `rimBadgeText`, `rimNowText`, Draw by hand; 8 new strings, ja/zh-Hant through Gemini | `rimStepText.test.ts` "names only the keys Rim as Step 1 draws", `rimStage.test.ts` "words the status line for the keys on screen" | Rim · 1/4 on an aligner: badge and footer say Next; denture Edit rim still says Done, its own key |
| D8b (UX) | `closeStep` asks on `dentalStage === 'rim'` rather than `isRimStep`, so a denture's Edit rim is covered | `commandWiring.test.ts` (the closeStep line) | denture, Edit rim, a hand point, x → "Go back to your files? The rim you drew is discarded…" |
| N1 (UX) | the discard passes a line to `leaveDentalToFiles` | `commandWiring.test.ts` "says what the discard did" | footer after Discard: "Drawing discarded. The rim in force stays as it was." |

Probe: with the production changes held back, exactly the 4 new guard tests outside `heldEdits.test.ts` failed; restored, all pass.
Gate: vendor, `npm test` 316 files / 2361 passed + 1 skipped, screens 18, build clean, `perf:check` ok on re-run (the first run
went 2.04x on `step4RemoveOneMs`, an engine-only timing this change does not touch, with every engine row 25-30% slow under
machine load; re-run 1.25x), walk ALL PASS 234 + u8/u8b skipped by design = 236 = `EXPECTED_CHECKS`.

### MD-10 — LOW — after a failed print-angle scan, a denture's Edit rim and Flip keys say to wait for a scan that is not running
- Confidence: CONFIRMED on screen (follow-up run, `2025-10-17_01143-006-22-prostheticbase_cad.stl` as Generic denture: "The print
  angles could not be scanned" and "could not be stood upright automatically") · S22 vocabulary, lens B · Layer L1.
- Evidence: `src/dental/dentalPredicates.ts:49` and `src/dental/dentalCommands.ts:259` give 'Wait until the print angles are checked.'
  for any of not-ready, not-proposed or busy. After a failed scan only `dentalProposed` is false and nothing is busy, so the line
  promises a wait that never ends (`scanOutcome.ts` header names the same trap for Next).
- **FIXED** 2026-12-05 (second follow-up). Fable and Codex both voted A, and Fable's wording was used. `scanBlocked`
  (`src/dental/dentalPredicates.ts`) keeps "Wait…" only for not-ready or busy. After a scan that failed or was cancelled it says
  "The print angles were not scanned, so the rim and sides are not known. Turn the denture with Free transform, then press Next."
  `flipBlocked` and the denture branch of Edit rim both use it. ja and zh-Hant come from Gemini. Guard `caseFlip.test.ts`
  (MD-10), seen failing with the fix removed. Verified on screen on the same sample: Edit rim, Flip front and Flip teeth side each
  carry the new line, and Free transform and Next, which it names, are both on that screen.

**MD-02 and MD-03, open since 11-21, FIXED in the second follow-up.** MD-02: the denture branch of `src/components/useExport.ts`
no longer returns early. An outcome with no files becomes the gate's `nothing-built` refusal, which is shown and kept like every
other refusal. MD-03: `saveProject` (`src/components/useProjectFile.ts`) says "Wait for the open to finish, then save." while an
open is running, instead of returning silently. Guards: `src/components/refusalLines.test.ts` (source text of the denture branch
and of `saveProject`), both seen failing without the fix. Neither was walked on screen; an empty denture export has no fixture. MD-01 and MD-04
fixed on 11-21 and still in place (`useProjectFile.ts` `saveOutcome`, walk `h0`). The size debt in `docs/size-debt.md` is a recorded
decision, not re-flagged.

### Verified controls
- ✓ A clicked Add is said only once its build lands (walk `x8b`), and a left-out one is listed and removable (`x8c`).
- ✓ A tip drag that goes out and comes back does not select (`a4w`); off the model cancels (`a4o`).
- ✓ Back on Rim, Step 1 asks before a drawing goes (code at `src/App.tsx:1429`; on screen this run through the x, which now shares it).
- ✓ Plate quota race: two drops admit exactly one (`q1`).
- ✓ Save, reload, open restores every kind of edit (`i1`–`i4`).

### Invariant register
I1. The STL the export writes is the scene the operator saw. I2. The leave prompt is armed while the plate holds work no file holds.
I3. A saved project reopens to the same work. I4. Every refusal on a primary path is said in its true words. I5. No request carrying
the user's data leaves localhost. I6. No exit or door drops or replaces the operator's work without a question (new: MD-05, MD-06).
I7. The status line claims a support only once a build has made it (new: MD-07, MD-08).

---

## Step 6 report

1. Fast lint + scope tests: `npm run vendor:check` green (geocore engine 71, 8b20c7d, hash verified); `npm run screens` 18 screens; `npm run build` clean (tsc with noUnusedLocals); `npm run perf:check` ok, every median within 2x of the saved run. Gate `typelab/output/diag-tools/gate38.sh`, w-status ALL-STEPS-EXITED-0.
2. /cia universal integrity: 5 findings — 0 CRITICAL, 0 HIGH, 3 MEDIUM (MD-05 fixed, MD-06 fixed, MD-07), 2 LOW (MD-08, MD-09). No commerce.
2b. VSM map: 18 rows → Systems 1–5 / 3*, changes since 11-21 marked (table above).
2a. S1–S24: one line each above; S15 and S23 carry tables.
2c. S19 host capability: unchanged since 11-21; no finding of this run depends on the browser engine.
2d. S20 detectors: D 8 (two new: `perf:check`, `commits:check`); C 3 report their own coverage (walk count, real-scan "ran N", vendor
    hash); H 1 watched for liveness (CI, milestones only); outermost check: CI on milestone tags (owner decision).
2e. S22.10 redraw census: not re-taken; no new long-running control this run. The held add ring (`AddFlash`) redraws from the `added`
    state, which MD-08 shows is single.
2f. S22.11 vocabulary: 1 retired name still on screen (Done/Cancel on Rim, Step 1: MD-09).
2g. S19.3 parity: 1 environment (this workstation) × 3 suites (unit, build, walk) RAN; CI not run on this commit (owner decision).
    Engines run: Chromium only.
2h. S19.4: no host or engine move — n/a.
2i. MAINTAINABILITY: M1 0 / M2 0 / M3 0 / M4 0 gaps after one fix (`typelab/README.md` linked `../open-decisions.md`, which does not
    exist; it now links `../docs/dental/open-decisions.md`). Hubs judged by hand on the 12-05 splits: `src/state/sceneNormalize.ts`
    (scene in, scene out: a job), `src/dental/dentalCommands.ts` (the key table: one job, says so), `viewport/babylon/viewportScene.ts`
    (one canvas in, scene + camera + dispose out: a job). None is a hub wearing a smaller line count. The two guards added this run read
    source text. That is a weaker class than a render test, and their comments say why (no DOM in this suite).
3. Full test suite: `npm test` 316 files, 2356 passed, 1 skipped (2357), 196.9 s, with both new guards in it.
4. Runtime walk: `npm run walk` ALL PASS (233 checks, 3661 s), plus u8/u8b skipped by design (fixture handed to rim define mode) = 235 = `EXPECTED_CHECKS`; 0 external requests, 0 console messages.
5. Fixes applied: MD-05 (`src/items/ItemsPage.tsx`, guard `ItemsPage.test.tsx`), MD-06 (`src/App.tsx` `closeStep`, guard
   `commandWiring.test.ts`), the M4 link (`typelab/README.md`), and the S13 dead function (`typelab/dentureReviewLayers.ts`). Written
   down, not fixed: MD-07, MD-08, MD-09 (each needs new locale strings; ja/zh-Hant go through Gemini), the 14 UX candidates (register),
   cross-spawn (INFORMATIONAL).
6. Tier: Screen — elapsed about 3 h 30 min, including the UX sweep (tier budget: 2–4 h).
7. Skill score: not run.
8. Runtime walk receipt: routes 1 app route, walked by me in the preview pane at 800×434, three.js renderer · error-log delta: 0
   console messages, per the gate's `h no console errors or warnings` · preview rows walked: 6 screens by me (deck with an Any model
   card; enlarged card; Print angle 2/4; Rim 1/4 detected; Rim 1/4 drawing; the Back ask on the x) · closed-loop actions: 4 walked by me
   (enlarge Open before and after the fix, Back from Print angle, the x on Rim with a drawing) · state-delta ladders: 1 (rim anchors
   0 → 2 → x → ask → Keep drawing → 2) · concurrency probes: 1 (the gate's `q1`). Captures are the screenshots in this session's
   transcript, taken through the preview pane; none saved to the repo (scan-derived pixels stay out of it).
9. Evidence ledger (§11a): 10 capabilities — 6 PASS / 0 FAIL / 4 UNVERIFIED / 0 UNPROVEN (table below).
10. Obligations (§E3): 7 from the invariant register — I6 CLOSED for its two doors (MD-05, MD-06, guards), I7 OPEN (MD-07, MD-08),
    I1–I5 as on 11-21 (I2 and I5 closed by their 11-21 fixes; I1, I3, I4 OPEN with MD-02 against I4); no owner 0, two owners 0.
11. Unknowns and contradictions: 3 unknowns (register below). 1 contradiction: Add waits for its build, Move does not (MD-07). 0 truncated outputs.
12. Wiring walk: question stated (top) · 3 lifecycles mapped (a hand edit to its build, a deck door to a screen, a step's exits) ·
    9 connections, 4 with a no on Q1–Q7 (enlarge door Q2, Rim x Q6, Move Q7, second Add Q7) · faults G1–G7: the gate's 6 of 7
    (G6 not run) · findings by layer L1/L2/L3: 1/4/0 · rule rows 7: covered 5 / gap 2 · gap register: this file and the UX register.
13. CI (S20.6): none on `9bbd40c8`: milestones only, by owner decision (CLAUDE.md). Latest CI run 43603544738 on a5c9f1db, success. The
    local gate is the gate. Not filed.
14. SURFACE — 6 surfaces rendered by me; doors per Any model card 3 (card key, stage marks, enlarge), 1 wrong (MD-05, fixed); exits per
    Rim, Step 1 3 (Back, x, Next), 1 unasked (MD-06, fixed). Quoted handler: `onOpen={() => { setEnlargedId(undefined); if (enlarged.anyModel) onAnyOpen(enlarged.id); else onStart(enlarged); }}`.
    · JOURNEY — 2 journeys walked by me (open an Any model; draw a rim and leave), plus the UX sweep's matrix at code level (4 lenses,
    40 candidates, 6 verified or traced to the code). Traps fired: 2 (a second door, an exit that says it keeps). · DESIGN — n/a. · GRAPH —
    not queried: every site was reached by address. · EXECUTORS — X0 tools; X3 three read-only lens reviewers (A, B/C, D) for candidates
    only; X5 main model for verification, grading and fixes. Every candidate was re-read by me before it became a finding. · TESTS — 2
    added, each seen failing without its fix. · COMPANIONS — cia-ux (the register); meddev row noted only.

### Evidence ledger (authority required / reached)

| Capability | Verdict | Evidence | What it shows |
|---|---|---|---|
| Enlarge Open on an Any model | PASS | my screen walk before and after the fix (A3/A3) | OBSERVED: aligner steps before, plain editor after |
| Rim, Step 1 x with a drawing | PASS | my screen walk after the fix (A3/A3) | OBSERVED: the Back question appears; Keep drawing keeps 2 anchors |
| Rim, Step 1 words | PASS after the follow-up (MD-09 fixed) | my screen walk before and after (A3/A3) | OBSERVED: before, "press Cancel" / "press Done" with ← and Next on screen; after, "Press Next…" |
| Add said once its build lands | PASS | gate walk `x8b` | OBSERVED by the walk |
| Left-out hand support listed | PASS | gate walk `x8c` | OBSERVED by the walk |
| Plate quota race (S2 probe) | PASS | gate walk `q1` | OBSERVED: one of two drops admitted |
| Save and reopen | PASS | gate walk `i1`–`i4` | OBSERVED: identical counts after reload |
| Move said before its build | PASS after the follow-up (MD-07 fixed) | gate walk `a4s` (A3/A3) | OBSERVED: a move the build left out read "Moving the support…" then "No support was built there: its path would run inside the model." |
| Second Add during a pending build | UNVERIFIED | `src/App.tsx:338` (A3 required / A0 reached) | the code path; not raced on screen |
| Babylon renderer | UNVERIFIED | none | not walked at HEAD |

### Unknown register (§E4)

| Question | Authority | Next evidence | Who | Blocks |
|---|---|---|---|---|
| Does a moved tip the build leaves out leave a "Support moved." line on screen? | A3 | ANSWERED 2026-12-05 by walk `a4s`: no longer; it says what the build made of it | agent | closed (MD-07 fixed) |
| Does a re-orient after the old enlarge door drop an Any model's supports? | A3 | the pre-fix tree, an Any model with supports, enlarge → Adjust → Next | agent | MD-05 grade (MEDIUM vs HIGH) |
| Is "review needed" meant to clear on Edit's Done? | owner (Fable + Codex) | the design note for auto-gen review | Fable + Codex | UX lead D1 |

### Expected and observed
I expected the C1/C2 pair (second Add, Move) to be CRITICAL: a support lost with no notice. Then I found the "not built" list
(`src/App.tsx:1905`, walk `x8c`), which names a left-out hand support on an aligner. So the loss is said, though not where the person
is looking, and both were graded down. I expected the Rim x to be covered by Back's question; it was not (MD-06).

Reference receipts: theory.md "a codebase has five systems whether or not anyone named them" | sweeps/ "the channel is the finding" |
wiring-walk.md "ten tested classes are not nine tested connections" | doctrine.md "an invariant is a sentence that can be false" |
reporting.md "the ledger is harsher on purpose" | evidence.md "a promise needs one owner and a witness" | browser-walks.md "three
observers, one subtraction" | surface-map.md "every blank cell is a cell nobody swept" | journey-map.md "the author walked one path and
called it the journey" | maintainability.md "a hub wearing a smaller line count" | code-graph-tools.md, test-tools.md, design-tools.md,
build-standard.md, build-orchestration.md, paired-run.md: not read (not owed at this tier and mode).
