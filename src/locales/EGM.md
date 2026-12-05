# Translation dictionaries (`src/locales`)

## Overview
Two data modules, one per non-English language: `ja.ts` (exports `ja`, 1262 lines) and `zh-Hant.ts` (exports `zhHant`, 1267 lines, Taiwan wording). Each is a flat `Dictionary = Record<string, string>` keyed by the English UI text (English IS the key). They hold no logic; `src/i18n.ts` imports them (`i18n.ts:7-8`) and layers retainer-word variants on top. There is no `README.md`; the contract for the keys is the guard tests (below), `src/glossary.ts`, and `docs/migration/glossary.md`.

## Interface
- `export const ja: Dictionary` — `locales/ja.ts:4`.
- `export const zhHant: Dictionary` — `locales/zh-Hant.ts:4` (ordered by section comments, e.g. "Header and panels").
- Key conventions: `{name}`/`{n}`/`{percent}` placeholders; plural pairs are two separate keys (`'{n} supports'`, `'1 support'`, `ja.ts:18-19`), chosen by `plural()`/`Message.other` in `i18n.ts:57,71`.
- `unusedKeys.test.ts` (:37 lines): a test-only module.

## Invariants
- No dead entry: every key must appear verbatim in `src/**` non-test code or in the vendored `editing/` / `host/` sources (`unusedKeys.test.ts`, `CODE.includes(key)`; escapes decoded first). A run-time-built key must be listed in `BUILT_AT_RUN_TIME` with a reason (empty today).
- No missing entry: every UI string and command label/hint/reason has a translation (`src/i18n.test.ts:132,168`), every progress stage in `STAGE_KEYS` is covered (`:185`), placeholders match across languages (`:194`).
- zh-Hant is free of mainland terms (`src/i18n.test.ts:227-231`) and each glossary concept uses its one term, with forbidden synonyms (`src/glossary.test.ts`, `src/glossary.ts`).
- Every character of `ja.ts` is in the Japanese title-font subset (`src/ui/japaneseSubset.test.ts`, `src/assets/fonts/japanese-subset.txt`); adding a kanji without regenerating the subset fails that test.
- Aligner sentences use exactly `アライナー` (ja) / `牙套` (zh-Hant), because `i18n.ts:95-106` derives retainer variants by regex replacing those words (`withRetainerLines`); a hand-written retainer line wins.
- Keys are English text, so rewording English text in code orphans its translation until `unusedKeys.test.ts` flags it.

## Side Effects
- None at runtime beyond being loaded into `DICTIONARY` at `src/i18n.ts` import time (module-level `withRetainerLines` runs once).

## Cross-Module Interactions
- Depends on: `import type { Dictionary } from '../i18n'` (type only; `i18n.ts` imports the values back — a type-only cycle).
- Used by: `src/i18n.ts` (`DICTIONARY`, `t`), `src/i18n.test.ts`, `src/glossary.test.ts`, `src/ui/japaneseSubset.test.ts`, `locales/unusedKeys.test.ts`, `scripts/walk.mjs` (per-locale pass, `--locales=en,ja,zh-Hant`).
- Shared state / events: none. Language selection and persistence (`localStorage['mixodental.lang']`) are in `src/i18n.ts`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Missing translation falls back to the English key | IMPLEMENTED | `i18n.ts:52` (`DICTIONARY[current][key] ?? key`) |
| No translation exists that nothing says | IMPLEMENTED | `unusedKeys.test.ts` (substring scan of all source) |
| Substring scan means a key found only inside a comment still "counts" as used | ASSUMED | `CODE.includes(key)` over raw source, no comment stripping |
| New ja/zh strings are reviewed for natural wording (Gemini) | INTENDED | project memory/CLAUDE.md note; no code path |
| Walk (`walk:locales`) visits the Items page in all languages | INTENDED | `docs/reviews.md` item 23 recorded it as a gap ("walk:locales never visits" the Items page); whether a later round closed it was not checked here; `i18n.test.ts:6-22` now scans all of `src/` incl. `items/` so the static half is covered |
| ja and zh-Hant have the same key set | ASSUMED | `i18n.test.ts:132-160` checks each against the code's strings, not the two against each other |

## Open Questions
- Is the `BUILT_AT_RUN_TIME` allow-list (empty) the right escape hatch for keys produced by `retainerLine()` — those exist only in the derived dictionary, never in these files?
- Japanese terms file for `termsText.ts`: the English/zh terms pages exist but Japanese falls back to English (`src/termsText.ts:13`); should that be tracked here?

## Verification
- Run: `npx vitest run src/locales src/i18n.test.ts src/glossary.test.ts`
