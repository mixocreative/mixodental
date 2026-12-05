import { describe, expect, it } from 'vitest';
import { itemsLeft } from './nextItem';
import type { PrintUnit } from '../state/project';

const unit = (id: string) => ({ id } as PrintUnit);
const plate = ['a', 'b', 'c', 'd'].map(unit);

describe('how many items are left', () => {
  it('counts every unit that is neither finished nor the one just done', () => {
    expect(itemsLeft(plate, [], undefined)).toBe(4);
    expect(itemsLeft(plate, ['a'], 'a')).toBe(3);
    expect(itemsLeft(plate, ['a', 'b', 'c', 'd'], 'd')).toBe(0);
  });

  /*
   * THE CASE THAT MATTERS AT THE HANDOVER. `exportedDental` adds the unit to `dentalFinished` before
   * the export runs, and `addAnotherDental` adds it again through `finished()`. So at that moment the
   * unit just done is usually in BOTH places, and sometimes in only one - exported but not yet
   * added-another. Either way it must not be counted as left.
   */
  it('never counts the unit just done, whether or not it reached the finished list', () => {
    expect(itemsLeft(plate, ['a'], 'a')).toBe(3);
    expect(itemsLeft(plate, [], 'a')).toBe(3);
  });
});
