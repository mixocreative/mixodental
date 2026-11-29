// Copyright (c) Mixo Creative.

import { describe, expect, it } from 'vitest';
import { waitUntil } from './waitUntil';

describe('waitUntil (Codex R7)', () => {
  it('returns as soon as the render shows the commit', async () => {
    let renders = 0;
    const pause = async () => { renders += 1; };
    expect(await waitUntil(() => renders >= 2, 20, pause)).toBe(true);
    expect(renders).toBe(2);
  });

  it('gives up after its tries and says so, rather than waiting for ever', async () => {
    let pauses = 0;
    expect(await waitUntil(() => false, 3, async () => { pauses += 1; })).toBe(false);
    expect(pauses).toBe(3);
  });

  it('does not wait at all when the scene already shows it', async () => {
    let pauses = 0;
    expect(await waitUntil(() => true, 20, async () => { pauses += 1; })).toBe(true);
    expect(pauses).toBe(0);
  });
});
