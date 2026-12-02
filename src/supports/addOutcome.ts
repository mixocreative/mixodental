// ONE JOB: what a support added by a click has come to, once the build that holds it has landed - or that it has not
// landed yet. Pure: the unit's hand-added ids and the build in, one answer out (tested in addOutcome.test.ts).

/*
 * WHY THIS EXISTS (owner's review, 2026-12-02: "adding support was very slow, user may think it is not responding and
 * click more and more"). Measured on the reference aligner: a click is in the scene in ~40 ms, but the build that draws
 * the new support lands ~5 s later - and twice of three it was LEFT OUT there ("the neck would leave the surface
 * inward"), so nothing new appeared at all, while the status already said "Support added.". The click's ring now
 * stays open until the build that holds it lands, and only then says what came of it.
 */

/** What the build said about one support it was asked to make. */
export interface LeftOut { readonly id: string; readonly reason: string }

export type AddOutcome =
  /** The build that holds it has not landed yet: keep the ring open, say nothing more. */
  | { kind: 'waiting' }
  /** The support is no longer asked for (Undo, Remove, the unit left): close the ring quietly. */
  | { kind: 'gone' }
  /** Built: it is drawn. */
  | { kind: 'built' }
  /** The build left it out: nothing new is drawn, so the operator must be told why. */
  | { kind: 'left-out'; reason: string };

export function addOutcome(added: { contactId: string }, scene: { manualIds: readonly string[] } | undefined,
  build: { manualIds: readonly string[]; leftOut: readonly LeftOut[] } | undefined): AddOutcome {
  if (!scene || !scene.manualIds.includes(added.contactId)) return { kind: 'gone' };
  // A build of an older version of the unit does not answer this click: only one that was asked to make it does.
  if (!build || !build.manualIds.includes(added.contactId)) return { kind: 'waiting' };
  const left = build.leftOut.find((entry) => entry.id === added.contactId);
  return left ? { kind: 'left-out', reason: left.reason } : { kind: 'built' };
}
