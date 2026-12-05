# Deck job summary (`src/deck`)

## Overview
One pure module, `jobSummary.ts`: the aggregate "how is the whole drop doing" line shown under the cards on the Items page. The folder's tool rail was handed over to `mixomesh/port/mixosupports/toolrail/` on 2026-11-18 (legacy `./README.md`, not modified, records why). It computes nothing of its own: every count comes from the same verdict functions the cards use (`items/rowState`), so the summary cannot contradict the list. The tool ids the flow walks live in `src/state/tools.ts`, not here.

## Interface
- `JobTally { clean, defective, refused, unchecked }` — `jobSummary.ts:57`.
- `jobTally(units: readonly PrintUnit[], refused: readonly { refusal: ImportRefusal }[]): JobTally` — `jobSummary.ts:75`.
- `jobSentence(tally): Message | undefined` — `jobSummary.ts:105`. Returns `'1 of these files needs a look.'` or `'{n} of these files need a look.'` (i18n keys, English = key).

## Invariants
- `defective` counts only `holes` and `malformed` verdicts (`DEFECTIVE`, `jobSummary.ts:73`); `repaired-open` is excluded because repair is cut from this release.
- A unit with no `diagnosis` is `unchecked` and counted nowhere else (`jobSummary.ts:78`).
- Refused files are counted through `verdictOfRefusal` and only `unreadable` / `too-big` states count (`jobSummary.ts:91-94`), not `refused.length`.
- The sentence is `undefined` when `defective + refused === 0`: silent when everything is sound (`jobSummary.ts:106-107`). `unchecked` never triggers a sentence.
- Pure: no React, no strings of its own beyond the two `Message` keys, no I/O.

## Side Effects
- None.

## Cross-Module Interactions
- Depends on: `../i18n` (`Message` type), `../items/rowState` (`verdictOfDiagnosis`, `verdictOfRefusal`, `ImportRefusal`, `RowState`), `../state/project` (`PrintUnit`).
- Used by: `src/items/ItemsPage.tsx:19,195` (`jobSentence(jobTally(units, refused))`); `src/i18n.test.ts` (coverage of its keys); its own test `jobSummary.test.ts`.
- Shared state / events: none. The reverse import (`deck` -> `items`) plus `items` -> `deck` is a two-folder cycle at the module level (`ItemsPage` imports `deck/jobSummary`; `jobSummary` imports `items/rowState`), not at the file level.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Summary and rows cannot disagree because both use the same classifiers | IMPLEMENTED | `jobSummary.ts:79,92` |
| A drop that is all sound says nothing | IMPLEMENTED | `jobSummary.ts:106-107` |
| `unchecked` units are visible to the operator somewhere | ASSUMED | the tally field exists (`:64`) but `jobSentence` ignores it; no consumer read in this partition |
| README: the folder "held the deck's tool rail until 2026-11-18" and nothing else lives here | IMPLEMENTED | folder contains only `jobSummary.ts` + test + README |
| `repaired-open` unreachable so omitted | INTENDED | comment `jobSummary.ts:68-72`; reachability is established in `items/rowState.ts` `verdictOfRepair` callers, not read here |

## Open Questions
- Is the folder boundary worth keeping for one 78-line file whose only caller is `ItemsPage`? (Owner may prefer it moved into `src/items`.)
- Should `unchecked` surface (e.g. an imported-before-the-check unit) or is silence intended?

## Verification
- Run: `npx vitest run src/deck`
