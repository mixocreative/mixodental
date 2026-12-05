# Goldfish review resolution: `src/EGM.md`

This is the Elephant's classification of the consolidated findings (`consolidated_review_report.md`). **PROPOSE FIX**
means I will edit the blueprint (and, where noted, a child contract). **CONTEST** means I keep the text and give the
reason. Every fix below is a documentation edit. Production code is not touched, as the task requires. The findings
that point at the code go into the blueprint as DIVERGES rows and Open Questions, so the owner can decide them.

## PROPOSE FIX

| Action | Edit to the blueprint |
|---|---|
| A1 | Rewrite the boundary paragraph (L16–19). The engine repo also ships the session reducer, command registry, keys, locks, status, toast and the worker host plumbing. This repo extends them through `declare module` and import-time registration (`main.tsx:3-4`, `vite.config.ts:41`). Add both registries and the augmentation to Globals (L162). New Open Question: should the session/command layer move into this repo? |
| A2 | Row 148: change "IMPLEMENTED (a known trap)" to **DIVERGES**, citing `App.tsx:197-200` vs `:267`. List the four workarounds it has caused. New Open Question: a scene that event handlers can read synchronously (`dispatch` advancing a ref, as `send` already does). |
| A3 | L11/L28/L143: name the migration to Babylon (`ui/renderer.ts:1-4`) and its open exit criterion. Babylon is not in the walk, and the deck rig is three.js only. |
| A4 | Fix the Off-thread row (L29): five workers, and export is a second mesh client. Add a "Concurrency and memory" section covering `HEAVY_JOBS` and what bypasses it, the analysis pool of 1–3, every timeout, and the peak engine count. |
| A5 | Correct L123 (what cancels a run). Row 137 gains the auto-gen commit count against `HISTORY_LIMIT`. New Open Question: should background work write into the operator's Undo? |
| A6 | Rewrite row 137 to cover coalescing, no-op, `replace`/`restore`/`cancelEdit`, and the per-step dental floor. |
| A7 | Split row 147. Denture worker: IMPLEMENTED (test-guarded, `typesReady.test.ts:157-181`). Analysis worker: ASSUMED, safe because aligner types cannot carry graphs (`typesReady.ts:70-75`) and `flatBase` resets in `finally`. |
| A8 | Row 145: change to ASSUMED (held per caller). List the four doors and cite the `ItemsPage.test.tsx` guard. Design note: the rule belongs inside `startItem`. |
| A9 | Narrow row 146 to "Back and the x ask". Open Question: can `mode.exit` (visible in dental mode, `commands.ts:261-265`) be reached at Rim? |
| A10 | Add an "App state outside history" inventory saying which entries the project saves. Reword Open Question 1 around access breadth (every hook gets the whole `sceneRef`/`sessionRef`/`dispatch`/`send`) rather than line count. Mark it as an owner question, because `docs/size-debt.md` is recorded as decided. |
| A11 | Mark `releaseFinished`'s premise stale (`App.tsx:404-407`). Mark `SCENES` stale (`sceneMap.ts:84`). Note that nothing switches a scene off and that `BENCH_REGIONS.place` is unread. Add `PlateOutline.tsx` to the dormant list. Row 151 becomes "retired on purpose". |
| A12 | Fix every wrong line listed in the consolidated report, and child `workers/EGM.md` L40. |
| A13 | Record `unitPurposes` in the A10 inventory: not saved, and outside Undo. It matters only for units with no typed work yet (`rowPurpose.ts:23-29`). |
| A14–A16 | Add each as an Open Question or a row note, marked PLAUSIBLE. |

## CONTEST

| Finding | Why I keep it |
|---|---|
| Z5's recommendation to **delete** the dormant plate and printer code | The owner's standing rule is "hand over, never just delete": removed code that helps mixomesh goes there with a README. The blueprint keeps Open Question 3 (keep or hand over). It does not recommend deletion. |
| A17 / Z12: drop line numbers from the shell section | The task asked for every claim to be verifiable against the source. The root keeps its `path:line` evidence, and gains one responsibility line per shell concern above the coordinates, so the coordinates support the responsibilities rather than replace them. |
| Z1's "the mode registry is a speculative abstraction" | It is the engine repo's design, shared with the rest of the Mixo line (the port to mixomesh). A1 records the fact and the open question. Judging the engine's API belongs in that repo's review, not this one. |

## Not run (recorded, not hidden)

Stage 6 (comprehension), stage 7's structural and style reviewers, and stage 8 (intermediate zoom-out) were not
dispatched. One re-audit round is allowed after the fixes land. If you want those stages, it should include them.

## Applied (owner: "Auto accept all", 2026-12-05)

All fourteen PROPOSE FIX rows were applied to `src/EGM.md`, and the A12 child fix to `src/workers/EGM.md` (line 40):
`createMeshWorker` is used only by the two `SupportMeshClient`s in `App.tsx:467-468`. The three CONTEST rows stand as
written above. New sections in the blueprint: "App state outside history" (A10, A13) and "Concurrency and memory" (A4).
Open Questions grew from four to ten (A2, A5, A9, A3, A11, A14, plus the five ask flags). Cited lines that the fixes
added were re-read against the source. A missing section or a broken link would have been reported by the link and
section check (`egm-links.mjs`, run from the session scratchpad): it found 0 broken links. It flagged 5 sections absent
from the root file: the leaf-template sections, which the root does not use because it follows the blueprint template.
Documentation only. Production code was not changed.

Not done: the one re-audit this round allows. Stages 6 (comprehension), 7 structural/style and 8 (intermediate
zoom-out) were never run, and the re-audit would be the place to include them.
