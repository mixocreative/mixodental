import { addOutcome, leftOutSentence, type AddOutcome } from '@mixo-geocore/editing/addOutcome';
import type { LeftOut } from '@mixo-geocore/host/core/supports/mesh';
import type { Vector } from '@mixo-geocore/host/core/vec3';

/*
 * ONE JOB: which hand edits of supports (an Add, a tip Move) are still waiting for the build that makes them, and the
 * one line to say once some have landed. Pure: the held edits and, per object, the scene and its build in; the edits
 * still waiting and a line out (tested in heldEdits.test.ts).
 *
 * WHY A LIST AND A POSITION (cia 2026-12-05, MD-07 and MD-08):
 * - A LIST, because a second Add within the build's ~5 s used to replace the first one's answer in a single slot, so a
 *   left-out first support was never said on the status line (MD-08).
 * - A POSITION, because a moved hand-placed tip KEEPS ITS ID. An older build already holds that id, at the old spot,
 *   so an id alone would call the move made before its build had decided anything - which is exactly what "Support
 *   moved." said at once until now (MD-07). A build answers an edit only if it has the id AT THE SPOT THE EDIT PUT IT;
 *   the scene still wants it only if the id is still there (an Undo of a move leaves the id, at the old spot).
 *
 * THE TRAP: comparing positions with a tolerance. The scene and the edit hold the very numbers the edit dispatched, so
 * an exact match is right; a tolerance would let the old spot of a short drag answer the new one.
 */

/** One hand edit waiting for its build. `position` is unit-local, the value the edit dispatched. */
export interface HeldEdit {
  readonly unitId: string;
  readonly contactId: string;
  readonly position: Vector;
  readonly kind: 'add' | 'move';
}

/** What `settleHeldEdits` needs to know about one object: its hand tips now, its latest build, and whether that failed. */
export interface HeldEditView {
  readonly scene?: { readonly manual: readonly { readonly id: string; readonly position: Vector }[] };
  readonly build?: { readonly manual: readonly { readonly id: string; readonly position: Vector }[]; readonly leftOut: readonly Pick<LeftOut, 'id' | 'reason'>[] };
  /** The build of the object AS IT STANDS failed. */
  readonly failed: boolean;
}

/** The status line, as an i18n key. */
export type HeldEditLine = { readonly key: string };

const samePlace = (a: Vector, b: Vector) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/** The ids in `points` that stand where `edit` put its tip. */
const idsAt = (points: readonly { id: string; position: Vector }[], edit: HeldEdit) =>
  points.filter((point) => point.id === edit.contactId && samePlace(point.position, edit.position)).map((point) => point.id);

/** What became of one held edit: geocore's `addOutcome`, asked with the ids that stand at the edit's spot. */
export function heldOutcome(edit: HeldEdit, view: HeldEditView): AddOutcome {
  return addOutcome({ contactId: edit.contactId },
    view.scene ? { manualIds: idsAt(view.scene.manual, edit) } : undefined,
    view.build ? { manualIds: idsAt(view.build.manual, edit), leftOut: view.build.leftOut } : undefined,
    view.failed);
}

/**
 * The edits still waiting, and the line for the ones that just landed.
 *
 * THE LINE: a left-out edit wins, because nothing new is drawn for it and the operator must be told; otherwise the
 * newest made edit says "added" or "moved". An edit that is gone (Undo, Remove, the object left) or whose build failed
 * says nothing here: the first was the operator's own act, and the second has its own line already.
 */
export function settleHeldEdits(held: readonly HeldEdit[], viewOf: (unitId: string) => HeldEditView): {
  /** `leftOutUnits`: the objects with a left-out edit, once each. The line says "the spot is marked", and only a check
   *  draws that mark, so the caller checks any of them no check has run on yet (UX sweep A4). */
  waiting: HeldEdit[]; settled: HeldEdit[]; leftOutUnits: string[]; line?: HeldEditLine;
} {
  const waiting: HeldEdit[] = [];
  const settled: HeldEdit[] = [];
  const leftOutUnits: string[] = [];
  let leftOut: string | undefined;
  let made: HeldEdit | undefined;
  for (const edit of held) {
    const outcome = heldOutcome(edit, viewOf(edit.unitId));
    if (outcome.kind === 'waiting') { waiting.push(edit); continue; }
    settled.push(edit);
    if (outcome.kind === 'left-out') {
      leftOut ??= outcome.reason;
      if (!leftOutUnits.includes(edit.unitId)) leftOutUnits.push(edit.unitId);
    } else if (outcome.kind === 'built') made = edit;
  }
  const line = leftOut !== undefined ? { key: leftOutSentence(leftOut) }
    : made ? { key: made.kind === 'move' ? 'Support moved.' : 'Support added.' }
    : undefined;
  return { waiting, settled, leftOutUnits, ...(line ? { line } : {}) };
}
