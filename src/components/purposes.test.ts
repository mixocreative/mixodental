import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DENTAL_KINDS } from '@mixo-geocore/host/dental/dentalKind';
import { ja } from '../locales/ja';
import { zhHant } from '../locales/zh-Hant';
import { ANY_MODEL, CATEGORY_TABLE, categoryAnswer, categoryOf, purposeCategories, typeBadge, typesOf } from './purposes';
import { engineKindOf, TYPE_CATEGORIES, type TypeCategory } from '../dentalTypes/typeFile';
import { registerTypes } from '../dentalTypes/typesReady';

const SHIPPED = import.meta.glob('/types/*/*.type.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/* From the repo root, where vitest runs. */
const art = (icon: string): string => `src/ui/assets/art/${icon}.svg`;

/*
 * THE CATEGORY TABLE IS COMPLETE. Adding a category is: a kind in the engine, a row in `CATEGORY_TABLE`, an SVG in
 * `src/ui/assets/art/`, and the label in both locales (`src/components/README.md`, "Adding a category"). The compiler
 * enforces the row; this test enforces the rest, so a category can never show without its icon or its words.
 */
describe('the category table', () => {
  it('has a row for every category a type file may name, each on an engine pipeline, and every pipeline used', () => {
    expect(Object.keys(CATEGORY_TABLE).sort()).toEqual([...TYPE_CATEGORIES].sort());
    for (const [category, row] of Object.entries(CATEGORY_TABLE)) {
      expect(DENTAL_KINDS, category).toContain(row.kind);
      expect(row.kind, category).toBe(engineKindOf(category as TypeCategory));
    }
    expect(new Set(Object.values(CATEGORY_TABLE).map((row) => row.kind))).toEqual(new Set(DENTAL_KINDS));
  });

  it('points every icon at a file in src/ui/assets/art', () => {
    for (const { icon } of [...Object.values(CATEGORY_TABLE), ANY_MODEL]) expect(existsSync(art(icon)), `${icon}.svg`).toBe(true);
  });

  it('has every label translated in Japanese and Taiwan Chinese', () => {
    for (const { label } of [...Object.values(CATEGORY_TABLE), ANY_MODEL]) {
      expect(ja[label], `ja: ${label}`).toBeTruthy();
      expect(zhHant[label], `zh-Hant: ${label}`).toBeTruthy();
    }
  });
});

describe('a type badge', () => {
  it('falls back to G for a profile no table or saved type names', () => {
    expect(typeBadge('reference-denture')).toEqual({ letter: 'G', style: 'generic' });
    expect(typeBadge('not-a-profile').letter).toBe('G');
  });
});

/*
 * A RETAINER IS ITS OWN CATEGORY (owner, 2026-11-28), on the aligner pipeline. Against the REAL type files, because the
 * failure is a file filed in the wrong folder or a loader that branches on the category: either puts the retainer back
 * under Aligner, or registers it as a denture.
 */
describe('the retainer category', () => {
  const found = registerTypes(SHIPPED);

  it('loads from types/retainer and runs on the aligner pipeline', () => {
    expect(found.refused).toEqual([]);
    expect(found.loaded.find((type) => type.id === 'retainer')?.category).toBe('retainer');
    expect(categoryOf('retainer')).toMatchObject({ category: 'retainer', kind: 'aligner', id: 'retainer', icon: 'retainer' });
  });

  it('is listed between aligner and denture, with only its own types', () => {
    expect(purposeCategories().map((entry) => entry.category)).toEqual(['aligner', 'retainer', 'denture']);
    expect(typesOf('retainer')).toEqual(['retainer']);
    expect(typesOf('aligner')).not.toContain('retainer');
    expect(typesOf('aligner')).toContain('reference-aligner');
    expect(categoryOf('reference-aligner')?.category).toBe('aligner');
  });

  it('wears the generic G', () => {
    expect(typeBadge('retainer')).toEqual({ letter: 'G', style: 'generic' });
  });
});

describe('picking a category', () => {
  it('keeps the type in force when its own category is picked again, and answers the default otherwise', () => {
    // The aligner category starts on the app's own default (`appDefaults.ts`), the saved Generic, not the built-in.
    const aligner = categoryOf('reference-aligner')!.id;
    expect(categoryAnswer(aligner, 'reference-aligner')).toBeUndefined();
    expect(categoryAnswer(aligner, aligner)).toBeUndefined();
    expect(categoryAnswer('reference-denture', 'reference-aligner')).toBe('reference-denture');
    expect(categoryAnswer(aligner, undefined)).toBe(aligner);
  });
});
