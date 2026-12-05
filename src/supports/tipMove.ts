import { tipMoveIntents, type TipTarget } from '@mixo-geocore/editing/tipDrag';
import { intentCommands } from './selection';
import type { PrintUnit, SceneCommand } from '../state/project';

/*
 * WHAT A DRAG ON A SUPPORT TIP MEANS lives in geocore `editing/tipDrag.ts` since 2026-12-05 (batch A4, shared
 * with mixomesh): may a press begin a move (`movePress`), what a release meant (`moveRelease`), the two frames
 * (`TipTarget` unit-local, `TipDrop` world) and the edits one move makes (`tipMoveIntents`). Read the rules and
 * their traps there; both viewports keep importing them from here, so neither adapter changed.
 *
 * THE TRAP THAT MOVED WITH IT, repeated because this is where a mixoDental reader looks first: `movePress` arms on
 * ANY support under the press, selected or not (round 42). Do not put `selected` back to make orbiting on a pillar
 * work again; that brings back the hidden two-step gesture the rule removed.
 */
export { movePress, moveRelease, type TipDrop, type TipPress, type TipRelease, type TipTarget } from '@mixo-geocore/editing/tipDrag';

/**
 * The commands one move makes, and the id the selection must follow afterwards: geocore's `tipMoveIntents` in this
 * app's command names. A manual tip moves in place (`manual/move`, its id and settings stay); an automatic tip
 * becomes a manual one at the new spot plus a deletion at the old, its settings carried to the new id.
 */
export function moveCommands(
  unit: Pick<PrintUnit, 'id' | 'manual' | 'contactSettings'>,
  pointId: string,
  to: TipTarget,
  createId: () => string,
): { commands: SceneCommand[]; selectId: string } {
  const { intents, selectId } = tipMoveIntents({ manual: unit.manual, settings: unit.contactSettings }, pointId, to, createId);
  return { commands: intentCommands(unit.id, intents), selectId };
}
