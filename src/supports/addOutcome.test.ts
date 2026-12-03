import { describe, expect, it } from 'vitest';
import { addOutcome, leftOutSentence, notBuiltByHand } from './addOutcome';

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
  it('resolves as failed, not waiting for good, when the build of the unit as it stands failed', () => {
    expect(addOutcome(added, { manualIds: ['manual-1'] }, undefined, true)).toEqual({ kind: 'failed' });
    expect(addOutcome(added, { manualIds: ['manual-1'] }, { manualIds: [], leftOut: [] }, true)).toEqual({ kind: 'failed' });
    // A build that holds it still answers.
    expect(addOutcome(added, { manualIds: ['manual-1'] }, { manualIds: ['manual-1'], leftOut: [] }, true)).toEqual({ kind: 'built' });
  });
  it('says why a support was left out, from the reason code alone', () => {
    expect(leftOutSentence('leave-out:pillar - every route crossed the model')).toContain('pillar would cross');
    expect(leftOutSentence('leave-out:neck')).toContain('neck would run into');
    expect(leftOutSentence('tip-check:neck-inward')).toContain('neck would run into');
    expect(leftOutSentence('tip-check:inside')).toContain('inside the model');
    expect(leftOutSentence('tip-check:cone')).toContain('surface beside it');
    expect(leftOutSentence('tip-check:fold')).toContain('nothing to push on');
    expect(leftOutSentence('something-new:else')).toContain('no safe way down');
    // Never the old pointer at a Details that said nothing.
    expect(leftOutSentence('leave-out:neck')).not.toContain('Details');
  });
  it('lists the hand-added supports the build left out that the unit still asks for, once each', () => {
    const leftOut = [{ id: 'manual-1', reason: 'leave-out:neck' }, { id: 'auto-7', reason: 'build-omission' }, { id: 'manual-2', reason: 'tip-check:inside' }, { id: 'manual-1', reason: 'x' }];
    expect(notBuiltByHand(['manual-1', 'manual-3'], leftOut)).toEqual(['manual-1']);
    expect(notBuiltByHand([], leftOut)).toEqual([]);
    expect(notBuiltByHand(['manual-1'], undefined)).toEqual([]);
  });
  it('is gone when the scene no longer asks for it (an Undo, a remove, the unit left)', () => {
    expect(addOutcome(added, { manualIds: [] }, { manualIds: ['manual-1'], leftOut: [] })).toEqual({ kind: 'gone' });
    expect(addOutcome(added, undefined, undefined)).toEqual({ kind: 'gone' });
  });
});
