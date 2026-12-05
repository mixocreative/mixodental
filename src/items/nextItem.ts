// Copyright (c) Mixo Creative.

import type { PrintUnit } from '../state/project';

/**
 * HOW MANY ITEMS ARE LEFT, and the order opening one must follow. The file keeps its old name
 * because `App.tsx` cites it for that order.
 *
 * The plan said the Items loop "needs one new session event" to get from item 1 to item 2. It does
 * not. `addAnotherDental` already makes exactly that transition — stage `review` to stage `aligner`,
 * `dentalAligner` back to `prompt`, and `dentalFinished` preserved through `finished()`, which
 * `src/dental/editing/session.test.ts` has proven since before this feature existed. The operator
 * says *which unit* by pressing that card's own key.
 *
 * So opening an item - a card's own open key, since the deck's Start key left on 2026-12-05 - is
 * three ordinary calls in this order, and the order is the whole subtlety:
 *
 *   1. `selection/set` with `activeUnitId` on the next unit — `startAligner`'s own staleness check
 *      reads `sceneRef.current.activeUnitId` and abandons the orient job if it is not the unit it was
 *      given, so the scene has to point at the next item BEFORE the job starts.
 *   2. `addAnotherDental` with the unit just finished — this is what returns the stage to `aligner`.
 *      `dentalLoading` is a no-op outside that stage (`editingMode.ts`), so a job started first would
 *      die silently.
 *   3. `startDentalAligner(next)`.
 *
 * Nothing here touches the session or the scene; it only reads them.
 */

/**
 * How many items are still to do, for the deck's "3 files left": every unit that is neither finished
 * nor the one just done. `nextItem`, which picked the unit the deck's Start key opened from this same
 * set, left with that key on 2026-12-05 (owner: "redundant and unhelpful") - every card opens itself.
 */
export const itemsLeft = (
  units: readonly PrintUnit[],
  finished: readonly string[],
  justDone?: string,
): number => units.filter((unit) => unit.id !== justDone && !finished.includes(unit.id)).length;
