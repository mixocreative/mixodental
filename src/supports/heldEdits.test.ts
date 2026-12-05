import { describe, expect, it } from 'vitest';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import { heldOutcome, settleHeldEdits, type HeldEdit, type HeldEditView } from './heldEdits';

const OLD: Vector = [1, 2, 3];
const NEW: Vector = [4, 5, 6];
const tip = (id: string, position: Vector) => ({ id, position });
const view = (scene: { id: string; position: Vector }[], build?: { id: string; position: Vector }[], leftOut: { id: string; reason: string }[] = [], failed = false): HeldEditView => ({
  scene: { manual: scene }, ...(build ? { build: { manual: build, leftOut } } : {}), failed,
});

describe('a held hand edit is answered only by the build that made it', () => {
  // MD-07: a moved hand tip keeps its id, so the build made before the move already holds it - at the old spot.
  it('a move waits while the only build holds the tip at its old spot', () => {
    const move: HeldEdit = { unitId: 'u', contactId: 'm1', position: NEW, kind: 'move' };
    expect(heldOutcome(move, view([tip('m1', NEW)], [tip('m1', OLD)])).kind).toBe('waiting');
    expect(heldOutcome(move, view([tip('m1', NEW)], [tip('m1', NEW)])).kind).toBe('built');
  });

  it('a move whose build left it out says so', () => {
    const move: HeldEdit = { unitId: 'u', contactId: 'm1', position: NEW, kind: 'move' };
    expect(heldOutcome(move, view([tip('m1', NEW)], [tip('m1', NEW)], [{ id: 'm1', reason: 'leave-out:pillar - x' }])))
      .toEqual({ kind: 'left-out', reason: 'leave-out:pillar - x' });
  });

  it('an Undo of a move (the id back at its old spot) is gone, not made', () => {
    const move: HeldEdit = { unitId: 'u', contactId: 'm1', position: NEW, kind: 'move' };
    expect(heldOutcome(move, view([tip('m1', OLD)], [tip('m1', OLD)])).kind).toBe('gone');
  });

  it('a failed build of the object as it stands closes the edit quietly', () => {
    const add: HeldEdit = { unitId: 'u', contactId: 'a1', position: NEW, kind: 'add' };
    expect(heldOutcome(add, view([tip('a1', NEW)], undefined, [], true)).kind).toBe('failed');
  });
});

describe('every held edit gets its own answer', () => {
  // MD-08: a second Add during the first one's build replaced the first one's answer in a single slot.
  it('a left-out first Add is said even when a second Add was made after it', () => {
    const first: HeldEdit = { unitId: 'u', contactId: 'a1', position: OLD, kind: 'add' };
    const second: HeldEdit = { unitId: 'u', contactId: 'a2', position: NEW, kind: 'add' };
    const both = view([tip('a1', OLD), tip('a2', NEW)], [tip('a1', OLD), tip('a2', NEW)], [{ id: 'a1', reason: 'leave-out:neck - x' }]);
    const { waiting, settled, leftOutUnits, line } = settleHeldEdits([first, second], () => both);
    expect(waiting).toEqual([]);
    expect(settled).toEqual([first, second]);
    expect(line?.key).toMatch(/^No support was built there: its neck/);
    // The object whose edit was left out, once: its mark needs a check (UX sweep A4).
    expect(leftOutUnits).toEqual(['u']);
  });

  it('keeps waiting the edits a build has not made yet, and says the ones it has', () => {
    const first: HeldEdit = { unitId: 'u', contactId: 'a1', position: OLD, kind: 'add' };
    const second: HeldEdit = { unitId: 'u', contactId: 'a2', position: NEW, kind: 'add' };
    const { waiting, line } = settleHeldEdits([first, second], () => view([tip('a1', OLD), tip('a2', NEW)], [tip('a1', OLD)]));
    expect(waiting).toEqual([second]);
    expect(line).toEqual({ key: 'Support added.' });
  });

  it('a made move says moved, and nothing landed says nothing', () => {
    const move: HeldEdit = { unitId: 'u', contactId: 'm1', position: NEW, kind: 'move' };
    expect(settleHeldEdits([move], () => view([tip('m1', NEW)], [tip('m1', NEW)])).line).toEqual({ key: 'Support moved.' });
    expect(settleHeldEdits([move], () => view([tip('m1', NEW)], [tip('m1', OLD)])).line).toBeUndefined();
  });
});
