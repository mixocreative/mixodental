import { describe, expect, it } from 'vitest';
import { ALIGNER_STEPS, stepNumber } from './stepCount';
import { STAGES } from '../items/stageMarks';

describe('the steps of a dental job', () => {
  it('number an aligner rim, print angle, support area, supports - 1 to 4', () => {
    expect(['rim', 'angle', 'area', 'supports'].map((step) => stepNumber(step as never, false))).toEqual([
      { at: 1, of: 4 }, { at: 2, of: 4 }, { at: 3, of: 4 }, { at: 4, of: 4 },
    ]);
  });
  it('keep a denture at two steps, with no rim step and no area step', () => {
    expect(stepNumber('angle', true)).toEqual({ at: 1, of: 2 });
    expect(stepNumber('supports', true)).toEqual({ at: 2, of: 2 });
    expect(stepNumber('rim', true)).toBeUndefined();
    expect(stepNumber('area', true)).toBeUndefined();
  });
  it('are the order of a deck card\'s stage marks, so the card and the flow count alike', () => {
    expect(STAGES).toEqual(ALIGNER_STEPS);
  });
});
