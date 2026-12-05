import { removalIntents, type EditIntent } from '@mixo-geocore/editing/editIntents';
import type { PrintUnit, SceneCommand } from '../state/project';

/*
 * ONE JOB: turn geocore's neutral edit intents into this app's scene commands, one for one.
 *
 * The rules (which edits, in which order, which settings carried) live in geocore `editing/editIntents.ts` and
 * `editing/tipDrag.ts`, shared with mixomesh (owner, 2026-12-05: support editing is "same and shared"). This file
 * only adds what geocore cannot know: the unit id and this app's command names. THE TRAP: an `if` here about what
 * an edit MEANS is the rule leaking back into one app; put it in geocore so both apps get it.
 */

/** A contact's own settings, as this app stores them. */
type ContactSettings = PrintUnit['contactSettings'][string];

/** Each intent becomes exactly one command of the same meaning, in the same order. */
export function intentCommands(unitId: string, intents: readonly EditIntent<ContactSettings>[]): SceneCommand[] {
  return intents.map((intent): SceneCommand => {
    switch (intent.kind) {
      case 'removeManual': return { type: 'manual/remove', unitId, pointId: intent.id };
      case 'markDeleted': return { type: 'deletion/add', unitId, pointIds: [...intent.ids] };
      case 'moveManual': return { type: 'manual/move', unitId, pointId: intent.id, position: intent.position, normal: intent.normal };
      case 'addManual': return { type: 'manual/add', unitId, point: intent.point };
      case 'setSettings': return { type: 'contactSettings/set', unitId, contactIds: [...intent.ids], patch: intent.patch };
    }
  });
}

// Manual contacts are removed outright; everything else is recorded as deleted (geocore `removalIntents`).
// The parameter names the two fields this reads, so a caller holding less than a whole unit - as
// `tipMove.ts` does - can ask without inventing one.
export function deleteCommands(unit: Pick<PrintUnit, 'id' | 'manual'>, ids: readonly string[]): SceneCommand[] {
  return intentCommands(unit.id, removalIntents(unit, ids));
}
