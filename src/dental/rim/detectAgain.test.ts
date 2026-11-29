import { describe, expect, it } from 'vitest';
import type { DentalRim } from '@mixo-geocore/host/dental/dental';
import { compareDetectedRim, rimCheckText, SAME_RIM_MM } from './detectAgain';

const rim = (points: number[]) => ({ points: new Float32Array(points) }) as unknown as DentalRim;

describe('Detect again on a detected rim', () => {
  const loop = [0, 0, 0, 10, 0, 0, 10, 10, 0];

  it('says "same" for the same loop, within float noise', () => {
    expect(compareDetectedRim(rim(loop), rim(loop.map((value) => value + SAME_RIM_MM / 2)))).toBe('same');
  });

  it('says "different" for a moved point, another point count, or nothing to compare with', () => {
    expect(compareDetectedRim(rim(loop), rim([...loop.slice(0, 8), 1]))).toBe('different');
    expect(compareDetectedRim(rim(loop), rim([...loop, 0, 10, 0]))).toBe('different');
    expect(compareDetectedRim(undefined, rim(loop))).toBe('different');
  });

  it('says "none" when detection found nothing, and keeps the rim in its words', () => {
    expect(compareDetectedRim(rim(loop), undefined)).toBe('none');
    expect(rimCheckText('none')).toMatch(/detected rim is kept/);
    // In an Edit detour the rim in force is the operator's drawing, and the line must say THAT is kept.
    expect(rimCheckText('none', true)).toBe('No rim was found. Your drawing is kept.');
  });
});
