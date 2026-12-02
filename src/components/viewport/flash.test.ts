import { describe, expect, it } from 'vitest';
import { FLASH_MS, PENDING_BEAT_MS, flashLook, pendingLook } from './flash';

describe('pendingLook', () => {
  it('never ends and stays visible while the support is being built', () => {
    for (const at of [0, PENDING_BEAT_MS / 2, 10_000, 60_000]) {
      const look = pendingLook(at);
      expect(look.opacity).toBeGreaterThanOrEqual(0.5);
      expect(look.scale).toBeGreaterThanOrEqual(1.3);
    }
    expect(pendingLook(PENDING_BEAT_MS / 2).scale).toBeGreaterThan(pendingLook(0).scale);
  });
});

describe('flashLook', () => {
  it('widens and fades over 400 ms, then is gone', () => {
    expect(FLASH_MS).toBe(400);
    expect(flashLook(0)).toEqual({ scale: 1, opacity: 0.9 });
    const mid = flashLook(200)!;
    expect(mid.scale).toBeGreaterThan(1);
    expect(mid.opacity).toBeLessThan(0.9);
    expect(flashLook(FLASH_MS)).toBeUndefined();
  });
});
