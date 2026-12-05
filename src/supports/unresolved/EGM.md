# Unresolved-point tooltip text (`src/supports/unresolved`)

## Overview

One pure module, `unresolvedText.ts`: the plain-language hover text of an unresolved-point bubble (a lowest point, island
or support tip that no support route reaches) and of a resolved mark (landing tier). It turns the engine's point kind and
gap numbers into an i18n `Message` (key + vars) so it re-translates with the language. The engine's own `reason` stays
English for batch reports. No legacy README (the parent README lists the folder in one row).

## Interface

- `unresolvedMessage(point, resolvable): Message` (`unresolvedText.ts:41`): `point` is `Pick<UnresolvedPoint, 'id'|'kind'|'heightMm'|'bestGapMm'|'neededMm'|'reason'>`; with `resolvable` it appends `RESOLVE_SENTENCE` as `then`.
- Classifiers: `isUnreachedLow(id)` (`denture-low-unreached-` prefix, `:17`), `isBareIsland(id)` (`island-` prefix, `:20`), `isRefusedIsland(point)` (kind `island` and reason starting `island's lowest point`, `:26`).
- Text tables: `SENTENCES` (private, by kind lowest/island/tip x gap/none, `:31-35`), `REFUSED_ISLAND_SENTENCE` (`:29`), `RESOLVE_SENTENCE` (`:38`), `LANDING_TIER_TEXT` (`allowed|other|no-support|unknown`, `:59-66`), `UNRESOLVED_KEYS` (every key the tooltip can use, for the i18n test, `:53-56`).
- Formatters: `heightText(mm)` (whole mm from 10 up, else one decimal, `:12`), `gapText(mm)` (`:14`).

## Invariants

- Every sentence key the module can emit is listed in `UNRESOLVED_KEYS` (`:53-56`) so `i18n.test.ts` can require translations; `LANDING_TIER_TEXT` values are NOT in that list (they are returned raw to callers, `:59-66`).
- `bestGapMm === null` selects the `none` sentence, never printing "null" (`:46-47`).
- Classification of a refused island depends on the engine's English reason prefix `island's lowest point` (`:26`): the UI words come from kind/gaps, but this one branch reads the engine's text.
- Pure: no engine, no React, no i18n runtime (only the `Message` type).

## Side Effects

- None.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/host/core/supports/mesh` (`UnresolvedPoint` type), `src/i18n` (`Message` type).
- Used by: `src/components/viewport/UnresolvedBubbles.tsx` (`unresolvedMessage`, `LANDING_TIER_TEXT`); `src/denture/steps/supports/resolvePoint.ts` (`isBareIsland`, `isRefusedIsland`, `isUnreachedLow`); `src/denture/steps/supports/useDentureSupports.ts` (`isBareIsland`, `LANDING_TIER_TEXT`); `src/i18n.test.ts` (key list).
- Shared state / events: none.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Tooltip is an i18n message re-translated with the language | IMPLEMENTED (returns `{ key, vars, then }`) | `unresolvedText.ts:41-50` |
| Every key it can use is in `UNRESOLVED_KEYS` | IMPLEMENTED for tooltip keys; not for `LANDING_TIER_TEXT` | `:53-56` vs `:59-66` |
| Refused-island detection stays valid across engine releases | ASSUMED (string prefix match on an engine reason) | `unresolvedText.ts:26` |
| `resolvable` mirrors the dental model landing | INTENDED (comment) | `:40`; callers decide `resolvable` |

## Open Questions

- Is `LANDING_TIER_TEXT` covered by the i18n key test, given it is exported separately from `UNRESOLVED_KEYS`?

## Verification

- Run: `npx vitest run src/supports/unresolved`
