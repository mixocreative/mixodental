// Copyright (c) Mixo Creative.

import { describe, expect, it } from 'vitest';
import { QueueSkips } from './queueSkips';

describe('QueueSkips (Codex R6)', () => {
  it('Discard on one file skips only that file: the other queued rebuild still runs', () => {
    const skips = new QueueSkips();
    skips.skip(['a']);
    expect(skips.take(['a', 'b'])).toEqual(['b']);
  });

  it('a file asked for again after its Discard is rebuilt', () => {
    const skips = new QueueSkips();
    skips.skip(['a']);
    skips.scheduled(['a']);
    expect(skips.take(['a'])).toEqual(['a']);
  });

  it('the list is spent when the queue fires, so an old skip never blocks a later request', () => {
    const skips = new QueueSkips();
    skips.skip(['a']);
    expect(skips.take(['b'])).toEqual(['b']);
    expect(skips.take(['a'])).toEqual(['a']);
  });
});
