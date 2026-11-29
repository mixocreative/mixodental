// Copyright (c) Mixo Creative.

/**
 * WHICH QUEUED REBUILDS A DISCARD CANCELS - one unit's, never the queue's (Codex R6, UX sweep 2026-11-29).
 *
 * The vendored `RegenerateQueue.cancel()` drops EVERY waiting id, so Discard on one file used to drop another file's
 * queued rebuild in silence. `vendor/` is not ours to change, so the host keeps this skip list beside it: an id
 * invalidated while it waits is skipped when the queue fires, and scheduling it again un-skips it.
 */
export class QueueSkips {
  private readonly ids = new Set<string>();

  /** These units' waiting rebuilds must not run (their state was discarded). */
  skip(unitIds: readonly string[]): void {
    for (const id of unitIds) this.ids.add(id);
  }

  /** These units were asked for again: a later request is a real one. */
  scheduled(unitIds: readonly string[]): void {
    for (const id of unitIds) this.ids.delete(id);
  }

  /** The queue fired with `due`: the ids that may run. The list is spent either way. */
  take(due: readonly string[]): string[] {
    const run = due.filter((id) => !this.ids.has(id));
    this.ids.clear();
    return run;
  }
}
