# Stage 7: Critic Review (`src/EGM.md`, full file)

Reviewer: `egm-design` against `zoom-out-standard.md`. These are the raw findings. They have not yet been verified
against the source; see `consolidated_review_report.md` for that step.

**Verdict: FAIL.**

- §0 passes: the objective and the system are clear.
- §1 and §3 fail. The blueprint records the shell's central stale-state problem as a working invariant when it is the root cause. It misdescribes the engine boundary and the worker layout.
- It does not challenge three decisions: background writes into the single undo history, the dormant code, and the two-renderer setup.

| # | Sev | Target lines | Finding | Source evidence (as reported) |
|---|---|---|---|---|
| C1 | 🔴 | 38–39, 148, 166–175 | The "one render behind" trap is the root cause, and the blueprint records it as a working invariant. `send` advances `sessionRef` before calling setState, but `dispatch` only queues an action. `historyReducer` is pure, so `dispatch` could advance the ref the same way `send` does. Instead the code carries workarounds: `stageAfter`/`exportAfter`/`generateAfter`, the hand-built unit in `changeAngle`, the deleted `startItem` guard, and the private scene copy in autoGen. None of this is in the Open Questions. | `App.tsx:198-201` vs `:254-268`; `:1585-1598`; `:1692-1746`; `:1773-1776`; `autoGen/useAutoGen.ts:175-201` |
| C2 | 🟡 | 16–19, 40–45, 162 | Session, commands, keys, locks and status all live in the vendored package. The app extends them through `declare module` augmentation and import-time registration. Two consequences: a new command needs an engine change, and behaviour depends on import order. Neither the registries nor the augmentation appear under Globals. | `App.tsx:112-117,148-151`; `dental/editingMode.ts:3-5,13,39`; `dental/dentalSession.ts:180-238`; `denture/state/dentureCommands.ts:9-25` |
| C3 | 🟡 | 29, 155–156 | There is no "export" worker; export is a second `SupportMeshClient` in `per-job` mode. `HEAVY_JOBS` covers only preview, export and six analysis job kinds. Denture, import, project and the main-thread rim call bypass it. Peak memory is never stated (about 8 engine instances). The timeouts are wrong: analysis also uses 10 min and import uses 5 min. | `App.tsx:183,466-469`; `workers/factories.ts:12-16`; `workers/analysisClient.ts:40-41,64-65`; `denture/engine/dentureClient.ts:22,57`; `useDentureRim.ts:87` |
| C4 | 🟡 | 122–123, 137 | Auto-gen commits 4–5 batches per card into the 100-step history, so about 25 cards push out every step the operator made. L123's claim that "an operator edit cancels it" is overstated: only 3 explicit sites cancel, and `live()` checks the generation and whether the unit still exists. | `autoGen/pipeline.ts:168,186,241,254,277`; `useAutoGen.ts:197-199,208`; `state/history.ts:18,53-54`; `App.tsx:567,621,1641` |
| C5 | 🟡 | 11, 28, 143 | The two renderers are presented as permanent. The owner decided on a migration to Babylon, after which three.js is removed. Babylon parity is not in the gate (the walk is three.js only), there is no exit criterion, and the pointer logic is duplicated. | `docs/design.md:3706-3710,4181-4197`; `CLAUDE.md:94`; `docs/size-debt.md:145-162` |
| C6 | 🟡 | 25, 37–49, 168–170 | App holds 52 `useState`/`useRef`, much of it flow state, so it is not just "composing". Open Question 1 inherits the size-debt measurement, which is circular: every hook gets the full `sceneRef`/`sessionRef`/`dispatch`/`send`, so every extraction counts as a hub. | `App.tsx:220,235,249,305-338,384-388`; hook calls `:460,825,1136,1145`; `size-debt.md:134-139` |
| C7 | 🟡 | 130, 147 | "Set before every job that reads it" is false for the analysis workers. Only the denture core sets the type graphs. Analysis jobs rely on other writers resetting the slots to null afterwards (as `flatBase` does in `finally`). That makes two unenforced conventions. | `dentalTypes/typeGraphs.ts:70-74`; `denture/engine/dentureCore.ts:76`; `workers/analysisWorker.ts:41-90`; `anyModel/flatBaseJob.ts:15,27-28` |
| C8 | 🟡 | 145 | "Every door opens the screen its card would" is marked IMPLEMENTED, yet `startItem` has no Any-model branch. The rule holds only because callers filter before calling it, so the status should be ASSUMED. | `App.tsx:1583,1695,1702-1703,1776,2362` |
| C9 | 🟢 | 150–151, 173 | The stated reason for `releaseFinished` no longer holds. L151 should not be DIVERGES, because the code is retired on purpose. `PlateOutline.tsx` is missing from the dormant list. | `App.tsx:396-420,671`; `usePlateArrange.ts:5-23` |
| C10 | 🟢 | 117–118 | Build currency depends on unit identity (`===`), which in turn depends on the reducer keeping untouched units unchanged. Any normalising pass or project open rebuilds every unit, and the blueprint does not evaluate this. | `plate/buildViews.ts:36,90`; `plate/releasedBuild.test.ts:37-40` |
| C11 | 🟢 | 124–125 | "Separate job host" understates the coupling: denture builds go into the shared `built` map, about 25 files import from denture, and the rim step calls the engine on the main thread. | `useSupportBuilds.ts:41-42,107`; `useDentureRim.ts:87` |
| C12 | 🟢 | 53 | `rescue.ts:111`/`:116` point past the end of a 30-line file. The real lines are `:22` and `:27`. | `src/rescue.ts` |

The reviewer did not check `graphify`, all child contracts, the localStorage keys (L157), or "316 test files" (L180).
