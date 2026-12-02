import { describe, expect, it } from 'vitest';
import { addOutcome } from './addOutcome';

const added = { contactId: 'manual-1' };

describe('what a clicked support came to', () => {
  it('is still waiting while no build has been asked to make it', () => {
    expect(addOutcome(added, { manualIds: ['manual-1'] }, undefined)).toEqual({ kind: 'waiting' });
    expect(addOutcome(added, { manualIds: ['manual-1'] }, { manualIds: [], leftOut: [] })).toEqual({ kind: 'waiting' });
  });
  it('is built once a build that holds it lands without leaving it out', () => {
    expect(addOutcome(added, { manualIds: ['manual-1'] }, { manualIds: ['manual-1'], leftOut: [] })).toEqual({ kind: 'built' });
  });
  it('is left out, with the build\'s reason, when that build could not make it', () => {
    const leftOut = [{ id: 'manual-1', reason: 'tip-check:neck-inward' }];
    expect(addOutcome(added, { manualIds: ['manual-1'] }, { manualIds: ['manual-1'], leftOut })).toEqual({ kind: 'left-out', reason: 'tip-check:neck-inward' });
  });
  it('is gone when the scene no longer asks for it (an Undo, a remove, the unit left)', () => {
    expect(addOutcome(added, { manualIds: [] }, { manualIds: ['manual-1'], leftOut: [] })).toEqual({ kind: 'gone' });
    expect(addOutcome(added, undefined, undefined)).toEqual({ kind: 'gone' });
  });
});
