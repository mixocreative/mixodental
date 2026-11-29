// Copyright (c) Mixo Creative.

/**
 * WAIT, BRIEFLY, FOR SOMETHING THE NEXT RENDER WILL SHOW (Codex R7, UX sweep 2026-11-29). `sceneRef` is one render behind
 * a dispatch, so a check made straight after an await can read the scene from before it. This polls `ready` until it
 * holds or `tries` run out, and says which - the caller decides what "not yet" means, so a lost race is never read as
 * "nothing there". `pause` is injected so the rule is tested without timers.
 */
export async function waitUntil(ready: () => boolean, tries: number, pause: () => Promise<void>): Promise<boolean> {
  for (let tried = 0; tried < tries; tried += 1) {
    if (ready()) return true;
    await pause();
  }
  return ready();
}
