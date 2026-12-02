/** How long the ring at a freshly added support stays. */
export const FLASH_MS = 400;

/** One breath of the held ring, in ms. */
export const PENDING_BEAT_MS = 900;

/**
 * The ring while its support is still being built (`supports/addOutcome.ts`): held open and breathing, never gone, so
 * a click is seen to have been taken during the ~5 s the build takes. It fades (`flashLook`) once the build lands.
 */
export function pendingLook(elapsed: number): { scale: number; opacity: number } {
  const beat = (1 - Math.cos((Math.max(0, elapsed) / PENDING_BEAT_MS) * Math.PI * 2)) / 2;
  return { scale: 1.3 + 0.4 * beat, opacity: 0.5 + 0.4 * beat };
}

/** The ring's size (a multiple of its start) and opacity `elapsed` ms in: it widens and fades; undefined once it is over. */
export function flashLook(elapsed: number): { scale: number; opacity: number } | undefined {
  if (elapsed < 0 || elapsed >= FLASH_MS) return undefined;
  const progress = elapsed / FLASH_MS;
  return { scale: 1 + 1.5 * progress, opacity: 0.9 * (1 - progress) };
}
