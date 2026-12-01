import { describe, expect, it, vi } from 'vitest';

/*
 * The saved type is "loaded" or not by whatever `typesReady` registered; the test sets it either way, because the case
 * that matters most is the one a normal run never shows - the saved type missing - and the app must then fall back to
 * the engine's built-in rather than point at a type that is not there.
 */
const loaded = vi.hoisted(() => ({ aligner: true }));
vi.mock('./typesReady', () => ({
  shippedCategory: (id: string) => (id === 'aligner-generic' && loaded.aligner ? 'aligner' : undefined),
}));

const { ALIGNER_TYPE_ID, appDefaultProfile, offeredType } = await import('./appDefaults');

describe('the type new work starts on', () => {
  it('is the saved Generic aligner (density 1, interim) while it is loaded', () => {
    loaded.aligner = true;
    expect(appDefaultProfile('aligner')).toBe(ALIGNER_TYPE_ID);
  });

  it('falls back to the engine built-in if the saved type did not load', () => {
    loaded.aligner = false;
    expect(appDefaultProfile('aligner')).toBe('reference-aligner');
    loaded.aligner = true;
  });

  it('leaves the denture on the engine default', () => {
    expect(appDefaultProfile('denture')).not.toBe(ALIGNER_TYPE_ID);
  });
});

describe('which types a picker offers', () => {
  it('no longer offers the built-in or the 1.5 type for new work', () => {
    expect(offeredType('reference-aligner', undefined)).toBe(false);
    expect(offeredType('reference-aligner', ALIGNER_TYPE_ID)).toBe(false);
    expect(offeredType('aligner-density-1-5', undefined)).toBe(false);
  });

  it('still shows it on a model that already carries it, so an old project reads true', () => {
    expect(offeredType('reference-aligner', 'reference-aligner')).toBe(true);
  });

  it('offers every other type', () => {
    expect(offeredType(ALIGNER_TYPE_ID, undefined)).toBe(true);
  });
});

describe('the real-scan gate', () => {
  it('reviews aligners on this same type, so the gate checks what new work runs (round 36)', async () => {
    const { APP_ALIGNER_TYPE } = await import('../../scripts/real-scan-gate-lib.mjs');
    expect(APP_ALIGNER_TYPE).toBe(ALIGNER_TYPE_ID);
  });
});
