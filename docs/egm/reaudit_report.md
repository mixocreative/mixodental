# Re-audit of `src/EGM.md` (round 2): stages 6, 7 and 8

This round re-audited the blueprint after the first round's 14 fixes were applied. It is the one re-audit that
`egm-review` allows per stage. Four reviewers ran, each in a fresh context:

- `egm-comprehension`: Stage 6, re-implementation standard.
- `egm-structural`: Stage 7, feature-spec standard.
- `egm-style`: Stage 7.
- `egm-zoom-out`: Stage 8, intermediate, reading the round-1 reports.

Each finding was checked against the source before it was applied. Only documentation changed.

## Stage 8: what round 1 left open

The intermediate zoom-out rated the round-1 findings as follows:

- **Addressed:** 17.
- **Partly addressed:** 6 (Z1, Z8, Z9, Z11, C2, and Z12 contested). The remaining gaps were the engine boundary, the
  repeated orientation work, the concurrency section and the state machine.
- **Overcorrected:** 1. The renderer row claimed the migration "cannot finish as planned".

## Findings and resolutions

| Id | Sev | Reviewer | Finding | Checked against | Resolution |
|---|---|---|---|---|---|
| N1 | 🔴 | zoom-out | "A new command, field or mode needs an engine change" is false. This repo adds all three from `src/`. | `dental/dentalSession.ts:238-292`; `dental/editingMode.ts:39`; `denture/state/dentureCommands.ts:13,25` | FIXED. The boundary paragraph now says only the generic reducer and registry contracts need an engine change. |
| N2 | 🔴 | zoom-out | The vendored package holds a third body, the domain rules (about 31 `host/dental` modules, 129 importers in `src/`). The worker host was miscounted among the 38 `editing/` modules. | `ls vendor/mixo-geocore/host/dental/*.ts` gives 31; grep gives 129 importers; `editing/*.ts` gives 38 | FIXED. The doc now describes "three bodies", and "what this repo owns" is narrowed. |
| S2/C1/St1 | 🔴 | all three | Status words drift beyond the four defined (about 12 variants, one of them outside the vocabulary). | — | FIXED. Each row now carries exactly one of the four words, with qualifiers moved to Evidence. The legend is a list, and ASSUMED is redefined as "no single check enforces it". |
| C2 | 🔴 | comprehension | "Realm" and "slot" are undefined, and "slot" is used with four meanings. | — | FIXED. Both are defined in a Terms table. Non-engine uses now say "module variable" or "one value". The two slot conventions are stated in flow 8. |
| C3 | 🔴 | comprehension | The vendored state machine has no contract. | — | FIXED. The extension surface is stated (the augmentation and registrations, with lines). The package is named as a fixed dependency. |
| S3 | 🔴 | structural | The root and `viewport/EGM.md` give the Babylon landing ring different statuses. | `viewport/EGM.md:74` | FIXED. The child row is now DIVERGES, worded as the intent. |
| S4 | 🔴 | structural | The root and the child templates differ, and nothing maps one to the other. | — | FIXED. A mapping line was added to the preamble. Moving untagged child invariants into tables is left for the next pass, below. |
| S1 | 🔴 | structural | The feature-spec standard requires Alternatives and Risks sections. | — | CONTESTED. That standard is for a proposal. This is a reverse-engineered description. Its risks are the DIVERGES and ASSUMED rows, and its alternatives sit in Decisions D2 and D4. |
| N3 | 🟡 | zoom-out | Open Question 5 can be answered from the code: `mode.exit` cannot be reached in dental mode. | `App.tsx:2641-2642`; `EditBar.tsx:57`; `keys.ts:83,87` | FIXED. The answer is recorded in T1. The question that is still open is whether `keepEdit`/`discardEdit` reach `leaveFor`. |
| N4 | 🟡 | zoom-out | A synchronous scene ref would not retire `stageAfter` or the command lag. | `App.tsx:1686-1692`; `:1868` | FIXED. Note 6 now lists which workarounds it would retire and which it would not. |
| N5 | 🟡 | zoom-out | The renderer row overcorrected. The plan includes the thumbnail port, and an exit criterion exists. | `docs/design.md:3706-3767`; `ui/renderer.ts:4-5,14` | FIXED. G9 is INTENDED, with the plan and the criterion cited. The remaining gap: the exit is judged by eye, and the walk tests three.js only. |
| N6 | 🟡 | zoom-out | The concurrency section misses `dental-orient` (batch orientation, up to 60 cards) outside the gate. The peak is 9, not about 8. | `analysisClient.ts:190`; `deckRig.ts:17` | FIXED |
| N11/C4 | 🟡 | zoom-out, comprehension | The modes, stages and steps are never laid out. | `dentalSession.ts:20,216-221`; `editingMode.ts:113-129` | FIXED. A "Modes and steps" table was added. |
| C5–C7, St3–St5 | 🟡 | comprehension, style | Undefined terms (door, stage mark, walk, cia ids, r3f, plate), and one thing under several names (unit/card/item, type/purpose/profile). | — | FIXED. Terms table added, and "plate" is kept only for the retired feature and the ledger's name. |
| S7/C8/St10 | 🟡 | all three | Rows are cross-referenced by nicknames, and "the dormant row" pointed at the wrong row. | — | FIXED. Rows are now G1–G21 and questions D1–D6 and T1–T3, all cited by id. |
| S6 | 🟡 | structural | The same fact is stated in three to five sections. | — | MOSTLY FIXED. Each fact is stated once and linked by id. The overview keeps one-clause pointers. |
| S8 | 🟡 | structural | The group table and the Subdirectories list are two indexes of the children. | — | FIXED. The group table has no links. Subdirectories is the only index. |
| S5 | 🟡 | structural | The invariants table mixed kinds of rows. | — | PARTLY. Each row is now a claim, including the dormant-code and scene-table rows (G19–G21). They stay in the table because each is a claim with a status. |
| St2/St6/St7 | 🟡 | style | Table cells were paragraphs. Flow 5 was an em-dash chain whose count did not match. The Undo claim packed three exceptions into one cell. | — | FIXED. Notes 1–6 were added under the tables. Flow 5 now says "two events". |
| N7 | 🟢 | zoom-out | Open Question 1 cited a ruling that does not exist and left out the two that do. | `docs/size-debt.md:123-128,141-143`; `CLAUDE.md` | FIXED in D1 |
| N8 | 🟢 | zoom-out | The add-outcome question is a scheduled fix, not an open question. | cia MD-08 | FIXED. It is now row G12 (DIVERGES, scheduled). |
| N9 | 🟢 | zoom-out | "The owner's rule" was cited without a source. | — | FIXED. D5 says where the rule is recorded and drops "retire it here". |
| N10 | 🟢 | zoom-out | `removeAsk` carries a unit. `App.tsx:306-313` is a stale comment. | `App.tsx:304-314` | FIXED in the state table and in D6 |
| S10–S12, St8, St9, St11, St12, C9–C12 | 🟢 | various | Heading wording, symbols in prose, claims without evidence, size-cap unit, the gate's meaning. | — | FIXED where they still applied after the rewrite. |

## Left for a next pass (written down, not done)

- Child contracts still have untagged Invariants bullets that cite a README or a comment (S4, e.g.
  `viewport/EGM.md:37,40`). They also still use status variants such as "IMPLEMENTED, UNVALIDATED", "(trap)" and
  "(cosmetic)" (S2). Only the root and the one contradicting row in `viewport` were brought into line. A sweep over the
  42 children is mechanical and was not done in this round.
- The README notice is worded three ways across the children (S12).

The review cap is reached. These are accepted as residual trade-offs, not hidden.

## The cold code review that ran beside it

Fable and Codex each reviewed the two cia fixes (MD-05, MD-06) with no memory of the author. One finding held and was fixed
in code: the enlarged card opened a card with no type under the default type (see MD-05 in
`docs/audits/cia-audit-report-2026-12-05.md`). Two leads went into `docs/UX-SWEEP-2026-12-05.md` as D8b and N1.
