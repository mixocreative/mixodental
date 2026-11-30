import { describe, expect, it } from 'vitest';
import { stageDoor } from './stageDoor';

describe('where a stage mark opens', () => {
  /*
   * THE RULE THE DOORS EXIST UNDER (Fable + Codex, round 19): a card with supports never reaches the print angle
   * except through Edit's own Change print angle, which asks before it deletes them.
   */
  it('sends the Angle of a built card through the confirm, never straight to Step 1', () => {
    expect(stageDoor('angle', { built: true, areaHeld: true, noRim: false }))
      .toEqual({ open: 'card', then: { command: 'dental.edit.angle', at: 'review' } });
    expect(stageDoor('angle', { built: true, areaHeld: false, noRim: true }))
      .toEqual({ open: 'card', then: { command: 'dental.edit.angle', at: 'review' } });
  });

  it('sends the Area of a built card to Edit and its area detour', () => {
    expect(stageDoor('area', { built: true, areaHeld: true, noRim: false }))
      .toEqual({ open: 'card', then: { command: 'dental.edit.area', at: 'review' } });
  });

  it('opens Supports through the card door, which lands at Edit or wherever the card stands', () => {
    expect(stageDoor('supports', { built: true, areaHeld: true, noRim: false })).toEqual({ open: 'card' });
    expect(stageDoor('supports', { built: false, areaHeld: false, noRim: false })).toEqual({ open: 'card' });
  });

  it('takes a card holding Step 2 work back to the angle by Step 2’s own Back', () => {
    expect(stageDoor('angle', { built: false, areaHeld: true, noRim: false }))
      .toEqual({ open: 'card', then: { command: 'dental.back', at: 'area' } });
    expect(stageDoor('area', { built: false, areaHeld: true, noRim: false })).toEqual({ open: 'card' });
  });

  it('goes straight to drawing a rim the batch did not find', () => {
    expect(stageDoor('angle', { built: false, areaHeld: false, noRim: true })).toEqual({ open: 'rim' });
    expect(stageDoor('angle', { built: false, areaHeld: false, noRim: false })).toEqual({ open: 'card' });
  });
});
