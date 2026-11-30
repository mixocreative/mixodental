import { describe, expect, it } from 'vitest';
import { ja } from './ja';
import { zhHant } from './zh-Hant';

/*
 * NO TRANSLATION THAT NOTHING SAYS (owner, 2026-11-30: "with that, a lot can be cleaned up?"). `i18n.test.ts` fails on a
 * string the app shows with no translation; nothing failed on the reverse, so every reworded or removed line left its
 * Japanese and Chinese behind - 73 of 1144 entries when this was written, among them the whole old orientation step.
 *
 * The check is plain: every key must appear, word for word, somewhere in the code that can show text - all of `src/`
 * and the engine's `editing/` and `host/` (whose labels this app translates). Escapes are decoded first, because the
 * source writes some characters as `’`. A key built at run time from pieces would fail here; none exists today,
 * and one that is added must be listed below WITH ITS REASON, not hidden by loosening the check.
 */
const SOURCES = Object.values({
  ...import.meta.glob<string>(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx', '!./**'], { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>(['../../vendor/mixo-geocore/editing/**/*.ts', '../../vendor/mixo-geocore/host/**/*.ts'], { query: '?raw', import: 'default', eager: true }),
});
const unescape = (text: string) => text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/\\'/g, "'");
const CODE = unescape(SOURCES.join('\n'));

/** Keys made at run time, which no source file spells out. Each needs its reason. */
const BUILT_AT_RUN_TIME: Readonly<Record<string, string>> = {};

describe('the translations', () => {
  for (const [lang, dictionary] of [['ja', ja], ['zh-Hant', zhHant]] as const) {
    it(`${lang} holds no entry that nothing in the app says`, () => {
      const unused = Object.keys(dictionary).filter((key) => !CODE.includes(key) && !(key in BUILT_AT_RUN_TIME));
      expect(unused).toEqual([]);
    });
  }

  /*
   * PROVED BY FAILING, NOT BY A PLACEHOLDER: on its first run (2026-11-30) this reported ten real leftovers the
   * one-off clean-up script had missed - double-quoted entries from the old plate packing - and those were deleted.
   */
});
