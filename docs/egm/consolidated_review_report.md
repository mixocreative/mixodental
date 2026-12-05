# Consolidated review: `src/EGM.md` (the reverse-engineered blueprint)

**Run:** 2026-12-05, `egm-review` with the "Consolidated report" preset.

**What ran:**

| Stage | Reviewer | Result |
|---|---|---|
| 5 | `egm-zoom-out` | ran |
| 7 | `egm-design` | ran |
| 9 | `egm-codebase-details` | ran, on the full file, since the doc has no implementation plan |

**What did not run, and why:**

| Stage | Reviewers | Reason |
|---|---|---|
| 6 | `egm-comprehension` | not dispatched |
| 7 | `egm-structural`, `egm-style` | not dispatched |
| 8 | intermediate zoom-out | not dispatched |
| 9 | `egm-implementation-readiness` | the blueprint has no implementation plan |

These stages judge how the prose reads, not what the architecture claims, so this report is **not** a full pass of all
five stages.

**Each finding was then checked against the source by the resolver** (the Elephant, this session), with read-only greps.

**Verdict:** the blueprint **fails** the zoom-out standard §1 and §3. The system it describes works. The document files
one root cause as a working invariant, draws the engine boundary in the wrong place, and lists several speculative or
stale pieces of machinery as neutral facts. Twelve of its own lines are wrong against the code.

Verification column:
- **CONFIRMED:** I read the cited line myself.
- **PLAUSIBLE:** the reviewer's evidence holds, but I did not trace the consequence.
- **DOWNGRADED / CORRECTED:** the source says less, or something different.

## Action items

### 🔴 Blockers

**A1. The engine boundary is drawn in the wrong place.** Raised as Z1, C2 and D1. **CONFIRMED.**
- **Doc lines:** 16–19, 40–45, 162.
- **What the doc says:** the engine is geometry, and "this repo is the host: state, screens, workers".
- **What the code shows:** the vendored, hash-locked `@mixo-geocore` also owns the UI state machine and the host
  plumbing:
  - the session reducer (`reduceSession`, `initialSession`, `startsEditing`);
  - the command registry, `resolve`, `keyAction`, the panel locks, the status lines and the undo toast;
  - `SupportMeshClient`, `TriangleGate`, `WorkerTask` and `serveTask`.
- **How the app extends it:** `declare module` augmentation, plus import-time registration (`registerEditMode`). Two
  things depend on that registration happening first: `main.tsx:3-4` and the vitest `setupFiles` (`vite.config.ts:41`).
- **Consequences:**
  - A new command or a new `ui` field means an engine-repo change and a new vendor hash.
  - The mode-registry extension system has exactly one registered mode.
- **Evidence:**
  - `App.tsx:112-151` (imports)
  - `dental/editingMode.ts:13,39`
  - `vendor/mixo-geocore/editing/commands.ts:18,261`
  - `vendor/mixo-geocore/editing/session.ts:134-136`
  - A stale pointer to a non-existent `src/editing/` folder at `README.md:214` and in the `App.tsx:214` comment.
- **Doc fix:** state the real boundary, and list the registries and the augmentation under Globals.
- **System question for the owner:** should the session and command layer live in this repo? Ungraded. It is a design
  choice, not a defect.

**A2. Two refs that move at different times is a root cause, filed as an invariant.** Raised as C1, Z2 and D10.
**CONFIRMED.**
- **Doc lines:** 38–39, 148, Open Questions.
- **Where the refs update:**
  - `send` writes `sessionRef.current = next` before it calls setState (`App.tsx:267`), so a session read in the same
    tick is current.
  - `dispatch` only queues a reducer action. `sceneRef.current` is assigned during render (`App.tsx:197-200`), so a
    scene read in the same tick is one render behind.
- **Workarounds this asymmetry has caused, each written separately:**
  - three after-render state machines (`stageAfter`, `exportAfter`, `generateAfter`);
  - a hand-built "unit after the dispatch" in `changeAngle`;
  - the `startItem` guard, deleted because "it cannot fire" (`App.tsx:1584-1599`, read);
  - auto-gen's private reduced copy of the scene (`autoGen/useAutoGen.ts:174-201`, read: "`sceneRef.current` is one
    render behind a dispatch").
- **Why a fix is possible:** `historyReducer` is pure, so `dispatch` could advance a ref synchronously the way `send`
  already does.
- **Doc fix:**
  - Reclassify row 148 from "IMPLEMENTED (a known trap)" to **DIVERGES**. Intent: one current scene. Code: a scene that
    lags inside events.
  - Add it as an Open Question that names the decision: one store that event handlers can read synchronously.

### 🟡 Major

**A3. Two renderers are a migration, not a settled pair.** Raised as Z3 and C5. **CONFIRMED.**
- **Doc lines:** 11, 28, 68–71, 143.
- **What the code says:** `ui/renderer.ts:1-4` reads "There are two while the app moves from three.js to Babylon (owner's
  decision, 2026-11-16)".
- **Gaps the blueprint does not name:**
  - Both engines are imported statically.
  - Deck thumbnails are always three.js (`viewport/deckRig.ts:3`, as reported).
  - Babylon parity is not in the gate, because the walk drives three.js.
  - There is no exit criterion.
- **Doc fix:** name the target renderer and the open exit criterion, and state that the deck rig blocks the migration
  from finishing.

**A4. Worker layout and admission control are misdescribed.** Raised as C3, Z9 and D2. **CONFIRMED.**
- **Doc lines:** 29, 109–112, 155–156.
- **No export worker:** there are five factories (`workers/factories.ts:12-16`, read). Export is a second
  `SupportMeshClient` on the mesh worker in `per-job` mode (`App.tsx:467-468`).
- **`HEAVY_JOBS` is never mentioned:** it is the app-wide `TriangleGate` (`App.tsx:182-183`, read) that placements,
  preview builds and exports share.
- **What the gate does not cover:** denture jobs, import, project, and the main-thread rim call
  (`useDentureRim.ts:87`, as reported).
- **Timeouts:** the doc gives only the denture timeout. The full list is analysis 10 min, batch-orient 2 min, import
  5 min and denture 10 min.
- **Pool size:** the analysis pool of 1–3 workers is missing.
- **Peak instance count:** never stated (about 8 engine instances).
- **Doc fix:** add a "Concurrency and memory" section that names every gate, queue and timeout.

**A5. Auto-gen fills the one undo history, and its cancellation is overstated.** Raised as C4 and D14. **CONFIRMED.**
- **Doc lines:** 122–123, 137.
- **Commit sites:** `autoGen/pipeline.ts:168,186,241,254,277`, read. Each commit is one `batch` dispatch, so each is one
  history step (`useAutoGen.ts:197-199`).
- **History cap:** `HISTORY_LIMIT = 100` (`state/history.ts:18`).
- **Consequence:** a deck of about 20–25 cards pushes every step the operator made out of the history. That is a
  reported estimate. The batch at `:241` sits in a loop, and I did not check the deck size cap.
- **What actually cancels a run:**
  - a type change (`App.tsx:567,621`);
  - opening the card (`:1641`);
  - `live()` noticing the unit has gone.

  "An operator edit to the running card cancels it" (L123) is therefore false as written.
- **Doc fix:** correct L123, and add an Open Question asking whether background work belongs in the operator's history.

**A6. The history row is too simple.** Raised as D3. **PLAUSIBLE.** The reviewer cited lines I did not re-read.
- **Doc line:** 137.
- **Behaviour the row omits:**
  - commands that share an `edit` key coalesce into one step;
  - an edit that ends where it started leaves no step;
  - no-op commands add no step;
  - `replace`, `restore` and `cancelEdit` exist;
  - each dental step also sets its own undo floor, after its commands land (`App.tsx:250-251,266,278-284`). The doc
    describes only the floor set on mode entry.
- **Doc fix:** rewrite the row.

**A7. The engine-slot row is wrong in both directions.** Raised as C7 and D5. **CORRECTED.**
- **Doc line:** 147.
- **What I found:**
  - `applyTypeGraphs` has one caller, `denture/engine/dentureCore.ts:76`. Read.
  - The analysis-worker jobs never set the type graph slots.
  - This is safe for two reasons. First, slots are per worker instance. Second, aligner types only ever carry the locked
    default zone graph (`dentalTypes/typesReady.ts:70-75`, read: "Only a denture job sets the graph slots"). The analysis
    worker keeps defaults, except during `flatBase`, which resets in `finally` (`anyModel/flatBaseJob.ts:15,27-28`).
- **"No test proves" is false:**
  - `typesReady.test.ts:157-169` proves that a typeless job does not inherit graphs.
  - `:172-181` is a tripwire: the denture worker never sets a slot, and `setCaseSlots` sets all three.
- **Doc fix:** split the row.
  - Denture worker: **IMPLEMENTED (test-guarded)**.
  - Analysis worker: **ASSUMED** — defaults hold because aligner types cannot carry graphs and `flatBase` resets.

**A8. "Every door opens the screen its card would" is enforced at each door, not in one place.** Raised as C8 and D8.
**CONFIRMED.**
- **Doc line:** 145.
- **Where the rule lives:** `startItem` (`App.tsx:1583`) has no Any-model branch, and `changeAngle` calls it directly
  (`:1776`). The rule holds only because each caller routes Any-model cards first:
  - `ItemRow.tsx:511-513`
  - `ItemsPage.tsx:411,494`
  - `openStage` (`App.tsx:1695`)
- **Doc fix:** status **ASSUMED (held per caller)**. Cite the guard `ItemsPage.test.tsx` "the enlarged card".
- **Design note:** the rule belongs inside `startItem`.

**A9. "Every exit asks before dropping the drawing" overclaims.** Raised as D7. **PLAUSIBLE.**
- **Doc line:** 146.
- **Evidence for the row:** it covers two exits, Back (`App.tsx:1429`) and the step card's x (the MD-06 guard).
- **The open exit:** `mode.exit` is `visible: s.mode !== 'off'` (`vendor/mixo-geocore/editing/commands.ts:261-265`,
  read), so it is visible in dental mode too. It sends `exit` with no question (`App.tsx:1456`).
- **Not traced:** whether any control or key reaches it at the Rim step. `keys.ts:83,87` map Esc to it only in edit and
  zones modes.
- **Doc fix:** narrow the row to "Back and x ask". Add this unknown to Open Questions. It is a follow-up for the UX
  register (cia-ux lens D).

**A10. `App.tsx` is a stateful hub, and Open Question 1 inherits a circular measure.** Raised as C6, Z11 and Z2.
**CONFIRMED** on the parts read.
- **Doc lines:** 25, 37–49, 168–170.
- **What App holds:** about 52 `useState`/`useRef`, many of them flow state:
  - the `built` and `failedBuilds` maps;
  - the undo floor and detour snapshots;
  - five separate "ask" flags (`App.tsx:305-329`);
  - the `added` slot;
  - `unitPurposes`;
  - `refusedFiles`.
- **Why extraction always measures as a hub:** every hook receives the full `sceneRef`, `sessionRef`, `dispatch` and
  `send`, so every extraction measures as a hub.
- **Doc fix:** add an inventory of the state App holds outside history, and say which of it the project file saves.
  Reword Open Question 1.
- **Owner question:** the size-debt ruling in `docs/size-debt.md` is recorded "decided". Questioning it is the owner's
  call, so this is ungraded.

**A11. Dormant and speculative machinery is listed as neutral.** Raised as Z5, Z6, Z7 and C9. **CONFIRMED** on the parts
read.
- **Doc lines:** 27, 65, 72, 92, 95, 150–151, 157–158, 173–174.
- **`releaseFinished`:** its stated precondition, "the deck does not exist yet" (`App.tsx:404-407`, read), is now false.
  The deck and its thumbnails exist. Meanwhile every read of `built` still pays the `HeldBuild` narrowing.
- **`SCENES` is stale:** the `start` entry says `StartScreenId` is `task`/`type`/`file` (`scenes/sceneMap.ts:84`, read).
  The real ids are `drop`/`items`/`file` (`StartScreen.tsx:17`, reported).
- **Unused pieces:** nothing ever switches a scene off. `BENCH_REGIONS.place` is unread.
- **Plate drawing code:** it survives in both renderers. `PlateOutline.tsx` is missing from the dormant list.
- **Row 151:** it should read "retired on purpose", not DIVERGES.
- **Doc fix:** mark each of these as DIVERGES or stale, with its premise.
- **Not taken:** Z5's "delete it" recommendation (see CONTEST in `goldfish_review_report.md`).

**A12. Doc lines that are wrong against the code.** Raised as C12, D4, D11–D15 and Z10. **CONFIRMED** where marked.
- `rescue.ts:111`/`:116` → `:22`/`:27`. The file is 29 lines. Read.
- Row 139 cites `useProjectFile.ts:44-53` for `saveOutcome`. Those lines are the `beforeunload` effect. `saveOutcome` is
  at `:132-136`.
- Row 138 cites `projectEncoding.ts` for the header and version. They are in `projectFile.ts:18`. The file is gzip only
  when `CompressionStream` exists. It has a size cap of `triangleLimit × 100`.
- Line 110: glTF is parsed on the main thread (`useImportFiles.ts:192-194`). Only the weld runs in the worker.
- Line 150: the file is `plate/releasedBuild.ts:77`, not `plate/releaseFinished`.
- Line 149: the i18n test is a heuristic. It reads single-quoted strings only, skips `${`, and excludes `src/kit`.
- Line 162, Globals, is missing:
  - `window.__mixoBootTimer` (`main.tsx:33`);
  - `?theme=`;
  - `PanelBoundary`, the per-panel crash boundary (`App.tsx:2315,2558,2624,2647`);
  - `StrictMode`.
- Lines 21–31: the five layers are a folder grouping, not a dependency rule. `i18n.ts:9` (Shell) imports Flows. The only
  enforced boundary is three.js.
- Child `workers/EGM.md` L40: `src/supports/*` does not use `createMeshWorker`. Only `App.tsx:467-468` does.

### 🟢 Nits

- **A13.** `unitPurposes` (a file's type) is App `useState`: it is outside Undo and not in the project file. Raised as
  Z4. **DOWNGRADED.**
  - `purposeOfUnit` lets a unit's own work win over the type chosen this sitting (`items/rowPurpose.ts:23-29`, read).
  - So only a unit with no typed work yet loses its type on save, or keeps a stale type after an Undo.
  - Record it in the outside-history inventory (A10).
- **A14.** The same orientation is computed once per door: batch detect (`useBatchDetect.ts:128`, read), Step 1
  (`useDentalFlow`) and auto-gen (`pipeline.ts:161`). Raised as Z8. **PLAUSIBLE.**
  - Not traced: whether Step 1 reuses the batch result.
  - Not verified: that the engine is deterministic.
  - Record as an Open Question.
- **A15.** Build currency depends on unit identity (`===`). Raised as C10. **PLAUSIBLE.** State that dependency in the
  build-views row.
- **A16.** The denture coupling is understated. Raised as C11. **PLAUSIBLE.**
  - Denture builds go into the shared `built` map.
  - About 25 files import from `denture/`.
  - The rim step runs the engine on the main thread.
- **A17.** The shell section is written as line numbers rather than responsibilities. Raised as Z12. **Partly
  contested** (see `goldfish_review_report.md`).

## Traceability matrix

| Action | Zoom-out (Stage 5) | Design critic (Stage 7) | Codebase details (Stage 9) |
|---|---|---|---|
| A1 | Z1 | C2 | D1 |
| A2 | Z2 | C1 | D10 |
| A3 | Z3 | C5 | — |
| A4 | Z9 | C3 | D2 |
| A5 | — | C4 | D14 (cancel) |
| A6 | — | — | D3 |
| A7 | — | C7 | D5 |
| A8 | — | C8 | D8 |
| A9 | — | — | D7 |
| A10 | Z2, Z11 | C6 | — |
| A11 | Z5, Z6, Z7 | C9 | D14 (file name) |
| A12 | Z10 | C12 | D4, D6, D9, D11, D12, D13, D14, D15 |
| A13 | Z4 | — | — |
| A14 | Z8 | — | — |
| A15 | — | C10 | — |
| A16 | — | C11 | — |
| A17 | Z12 | — | — |

**Source findings for the owner (outside the doc):**
- A2 (the scene ref lag)
- A5 (auto-gen floods Undo)
- A9 (whether `mode.exit` is reachable at Rim)
- A3 (the renderer exit criterion)

None of these was changed. The task said production code is not to be modified yet.
