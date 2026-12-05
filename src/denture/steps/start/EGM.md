# Denture start-screen words (`src/denture/steps/start`)

## Overview
One table of the file step's words for each job kind (aligner, denture; retainer derived from the aligner). It is the only content of the folder; the start screen's "Denture" key itself is a data row in `src/components/purposes.ts`, not a component here.

## Interface
- `FileStepText` `{heading, hint, input, status}` (`startText.ts:9`).
- `fileStepText(kind: WordKind): FileStepText` (`startText.ts:25`): `TEXT[kind]` for aligner and denture; for `retainer` the aligner strings passed through `retainerLine`.

## Invariants
- `TEXT` is `Record<DentalKind, FileStepText>`, so a new engine kind fails to compile until it has a row (`startText.ts:19`).
- The retainer text is derived mechanically, never a third copy (`startText.ts:27-28`).
- Strings are English i18n keys; callers translate (`startText.ts:5`).

## Side Effects
- None. Pure data and one pure function.

## Cross-Module Interactions
- Depends on: [root](../../EGM.md) `kindText.retainerLine`, `WordKind` (`startText.ts:2`).
- Used by: `App.tsx`, `components/DentalSteps.tsx`, `components/StartScreen.tsx` (imports of `denture/steps/start/startText`).
- Shared state / events: none.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Aligner and denture screens stay one component | INTENDED | comment `startText.ts:5-6`; consumers import `fileStepText` |
| Retainer wording derives from aligner wording | IMPLEMENTED | `startText.ts:25-29` |
| Every key here has ja and zh-Hant entries | ASSUMED | enforced by i18n tests elsewhere (`src/i18n.test.ts`), not in this folder |

## Open Questions
- The denture `hint` ends "stood upright" while `kindText.ts` carries a separate sentence for the same idea; two sources for one phrase.

## Verification
- Run: `npx vitest run src/denture/steps/start`
