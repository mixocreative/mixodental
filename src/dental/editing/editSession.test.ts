import { describe, expect, it } from 'vitest';
import { resolve, type UiState } from '@mixo-geocore/editing/commands';
import { keyAction } from '@mixo-geocore/editing/keys';
import { initialSession, reduceSession, type EditSession, type SessionEvent } from '@mixo-geocore/editing/session';
import { READY } from './uiFixture';
import '../editingMode';

/*
 * EDIT, NOT PREPARE (docs/EDIT-WORKFLOW-PLAN.md section 7, agreed by Fable and Codex). A file that already has its
 * supports opens on one screen with no step number, no Back and no Next, and it ends with Done or Discard changes.
 * Owner, 2026-11-28: the Back/Next "still goes thru the steps, which would be confusing", and "user may accidently
 * jsut exit without know if edits were saved or discarded".
 */

const run = (state: EditSession, ...events: SessionEvent[]) => events.reduce(reduceSession, state);
const entered = run(initialSession,
  { type: 'activeUnitChanged', id: 'u1' },
  { type: 'startDental', profile: 'reference-aligner', resume: true });
const editing = run(entered, { type: 'openDentalSupports', unitId: 'u1' });

const editUi = (change: Partial<UiState> = {}): UiState =>
  ({ ...READY, mode: 'dental', dentalStage: 'review', dentalEditing: true, dentalReviewReady: true, tool: 'select', ...change });
const prepareUi = (change: Partial<UiState> = {}): UiState => editUi({ dentalEditing: false, ...change });

describe('the Edit session', () => {
  it('is what the built-file door opens, and a fresh start is never Edit', () => {
    expect(editing.dentalStage).toBe('review');
    expect(editing.dentalEditing).toBe(true);
    expect(entered.dentalEditing).toBe(false);
    // Opening the next file starts Prepare clean, even straight after an Edit.
    expect(run(editing, { type: 'exit' }, { type: 'startDental', profile: 'reference-aligner', resume: true }).dentalEditing).toBe(false);
  });

  it('offers Done and Discard changes, and none of the step keys', () => {
    for (const id of ['dental.editDone', 'dental.editDiscard'] as const) expect(resolve(id, editUi()).visible, id).toBe(true);
    for (const id of ['dental.back', 'dental.addAnother', 'dental.export', 'dental.finish'] as const) expect(resolve(id, editUi()).visible, id).toBe(false);
    expect(resolve('dental.editDone', editUi()).role).toBe('primary');
  });

  it('leaves Prepare exactly as it was: its step keys, and no Edit keys', () => {
    expect(resolve('dental.back', prepareUi()).visible).toBe(true);
    expect(resolve('dental.addAnother', prepareUi()).visible).toBe(true);
    for (const id of ['dental.editDone', 'dental.editDiscard'] as const) expect(resolve(id, prepareUi()).visible, id).toBe(false);
  });

  it('holds Done while supports are building, with the reason', () => {
    const building = resolve('dental.editDone', editUi({ generating: true }));
    expect(building.enabled).toBe(false);
    expect(building.disabledReason).toBeTruthy();
  });

  /*
   * ESC NEVER MEANS DONE OR DISCARD. The ladder still clears a selection and puts the tool back to Select, and then
   * stops: with no Back in Edit, the old last rung (`dental.back`) would have left the screen on a keystroke.
   */
  /*
   * EDIT'S EARLIER CHOICES ARE DETOURS (docs/EDIT-WORKFLOW-PLAN.md part 4): the area and the rim open from the Edit
   * screen and every way out of them lands on Edit again - never on Step 1 or Step 2 of a sequence the operator never
   * entered. Change print angle is the one that leaves, after a question (App.tsx).
   */
  it('opens the support area and the rim as detours that come back to Edit', () => {
    const area = run(editing, { type: 'editDentalArea' });
    expect(area.dentalStage).toBe('area');
    expect(area.dentalEditing).toBe(true);
    expect(run(area, { type: 'backDental' }).dentalStage).toBe('review');
    expect(run(area, { type: 'acceptDentalArea' }).dentalStage).toBe('review');
    const rim = run(editing, { type: 'dentalRimReopen', rimCase: 'detected' });
    expect(rim.dentalStage).toBe('rim');
    expect(run(rim, { type: 'backDental' }).dentalStage).toBe('review');
    // Done on a rim inside Edit goes on to the area, where the supports are rebuilt - not to Step 1.
    expect(run(rim, { type: 'dentalRimDefined' }).dentalStage).toBe('area');
    // Prepare never takes the detour: there is no Edit to come back to.
    expect(run(entered, { type: 'editDentalArea' })).toBe(entered);
  });

  it('resumes Prepare at Step 2 from a fresh session, never inside Edit', () => {
    const resumed = run(entered, { type: 'openDentalArea', unitId: 'u1' });
    expect(resumed.dentalStage).toBe('area');
    expect(resumed.dentalUnitId).toBe('u1');
    expect(resumed.dentalEditing).toBe(false);
    expect(run(editing, { type: 'openDentalArea', unitId: 'u1' })).toBe(editing);
  });

  it('lists the earlier choices in Edit only, with words for the detour keys', () => {
    for (const id of ['dental.edit.area', 'dental.rim.enter', 'dental.edit.angle'] as const) {
      expect(resolve(id, editUi()).visible, id).toBe(true);
      expect(resolve(id, prepareUi()).visible, id).toBe(false);
    }
    expect(resolve('dental.edit.area', editUi({ dentalKind: 'denture' })).visible).toBe(false);
    expect(resolve('dental.edit.angle', editUi({ dentalKind: 'denture' })).visible).toBe(true);
    const detour = editUi({ dentalStage: 'area' });
    expect(resolve('dental.back', detour).label).toBe('Cancel');
    expect(resolve('dental.generate', detour).label).toBe('Done');
    expect(resolve('dental.generate', prepareUi({ dentalStage: 'area' })).label).toBe('Next');
  });

  it('lets Esc clear the selection and return to Select, then do nothing', () => {
    const key = (ui: UiState) => keyAction({ key: 'Escape', ctrl: false, shift: false, target: null, ui }).command;
    expect(key(editUi({ selection: 2 }))).toBe('edit.clearSelection');
    expect(key(editUi({ tool: 'add' }))).toBe('dental.tool.select');
    expect(key(editUi())).toBeUndefined();
    expect(key(prepareUi())).toBe('dental.back');
  });
});
