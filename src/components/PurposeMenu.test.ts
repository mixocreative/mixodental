// Copyright (c) Mixo Creative.

import { describe, expect, it } from 'vitest';
import { menuPlace } from './PurposeMenu';

describe('menuPlace (UX sweep A8)', () => {
  it('opens down, capped to the room below, when a useful list fits there', () => {
    expect(menuPlace({ top: 100, bottom: 132, left: 50 }, 1100, 800)).toEqual({ top: 136, left: 50, maxHeight: 480 });
  });

  it('opens UP near the foot of a short window, capped to the room above', () => {
    const at = menuPlace({ top: 401, bottom: 433, left: 245 }, 1100, 520);
    expect(at.top).toBeUndefined();
    expect(at.bottom).toBe(123);
    expect(at.maxHeight).toBe(312);
  });

  it('stays off the right edge', () => {
    expect(menuPlace({ top: 100, bottom: 132, left: 1050 }, 1100, 800).left).toBe(1100 - 176 - 8);
  });
});
