import { useCallback } from 'react';
import { planAddTip } from '@mixo-geocore/editing/addTip';
import { contactToRemove } from '@mixo-geocore/editing/removal';
import { selectsTips, type EditSession, type SessionEvent } from '@mixo-geocore/editing/session';
import { missStatus } from '@mixo-geocore/editing/status';
import { profileData } from '@mixo-geocore/host/dental/alignerProfiles';
import { inverseTransformDirection, inverseTransformPoint } from '@mixo-geocore/host/state/transform';
import { resolveSettings, withRekeyedHandWork } from '@mixo-geocore/host/supports/unitSupports';
import type { SupportPoint } from '@mixo-geocore/host/core/analysis/types';
import type { Vector } from '@mixo-geocore/host/core/vec3';
import type { SupportContact } from '@mixo-geocore/host/core/supports/mesh';
import type { DentalTipPreview } from '../components/useDentalPreview';
import type { Message } from '../i18n';
import type { PrintScene, PrintUnit, SceneCommand } from '../state/project';
import type { HeldEdit } from './heldEdits';
import { deleteCommands } from './selection';
import { moveCommands } from './tipMove';

/*
 * WHAT A POINTER DOES TO SUPPORTS: add one, remove one, pick one.
 *
 * These were nine callbacks in `App.tsx`, which is where every wire in the app already meets. They are
 * one subject - a click or a right-click on the model or on a support body - so they are one module,
 * and App keeps a call site.
 *
 * The dependency list below is long and deliberately explicit. It is the honest cost of this group:
 * adding a tip needs the area preview and the added-marker, removing one needs the contact list and
 * the status line. Passing them in names the coupling that was previously invisible, which is the
 * point of the move - a shorter list would mean a context or a store, and that is a different and
 * larger decision than this one.
 */
export interface SupportEditDeps {
  /** Live refs, not state: a pointer handler must read what is true NOW, not what it closed over. */
  session: { readonly current: EditSession };
  scene: { readonly current: PrintScene };
  /** The detected area and its tip preview, for the snapping that Step 2's Add does. */
  area: { readonly current: { inArea: boolean; dentalPreview: DentalTipPreview | undefined } };
  dispatch: (command: SceneCommand, edit?: string) => void;
  send: (event: SessionEvent) => void;
  setStatus: (key: string, vars?: Message['vars'], other?: string) => void;
  setStatusMessage: (message: Message) => void;
  /** Every contact of a unit that a click could hit, automatic and manual. */
  contactsOf: (unit: PrintUnit) => readonly SupportContact[];
  /**
   * Flashes a ring at a support just added. With `pending` and `contactId` the ring is held open until the build that
   * holds that support lands (App.tsx reads `addOutcome`), and only then is the outcome said.
   */
  setAdded: (next: (current: { seq: number } | undefined) => { unitId: string; point: Vector; normal: Vector; seq: number; pending?: boolean; contactId?: string }) => void;
  /** True when the add answered an outstanding "fix this spot", which says its own thing. */
  noteAdded: (unitId: string, position: Vector) => boolean;
  /** Holds an Add or a Move until the build that makes it lands; App says the outcome then (`heldEdits.ts`). */
  holdEdit: (edit: HeldEdit) => void;
}

export function useSupportEdits(deps: SupportEditDeps) {
  const { session, scene, area, dispatch, send, setStatus, setStatusMessage, contactsOf, setAdded, noteAdded, holdEdit } = deps;
  const unitOf = (unitId: string) => scene.current.units.find((candidate) => candidate.id === unitId);

  /**
   * Step 2's Add: the tip snaps to a suggested one within Click reach, and that candidate is hidden in
   * the same command so the operator never ends up with two tips a hair apart.
   */
  const addTip = useCallback((unit: PrintUnit, point: Vector, normal: Vector) => {
    const preview = area.current.dentalPreview;
    if (!preview || preview.unitId !== unit.id) return setStatus('Finding safe support tips…');
    const local = inverseTransformPoint(unit.transform, point);
    const reach = resolveSettings(unit.settings).eraseRadius;
    const gone = new Set(withRekeyedHandWork(unit, preview.localPoints).deleted);
    // The shared add-tip snapping (mixo-geocore editing/addTip); a spot under the profile's smallest angle from up is flagged.
    const plan = planAddTip({
      point: local, normal: inverseTransformDirection(unit.transform, normal), worldNormal: normal, reach,
      candidates: [...preview.localPoints, ...preview.localSuggested], removed: gone,
      overhangAngleDeg: unit.dental ? profileData(unit.dental.profileId).defaults.overhangAngleDeg : 180,
      createId: () => `manual-${crypto.randomUUID()}`,
    });
    dispatch({ type: 'batch', commands: [{ type: 'manual/add', unitId: unit.id, point: plan.contact }, ...(plan.removeId ? [{ type: 'deletion/add' as const, unitId: unit.id, pointIds: [plan.removeId] }] : [])] });
    setStatus(plan.status === 'faces-up' ? 'This spot faces up, so a tip here may not hold.' : 'Support added.');
  }, [area, dispatch, setStatus]);

  const onAddContact = useCallback((unitId: string, point: Vector, normal: Vector) => {
    if (session.current.mode === 'zones') return; // supports take no edits while painting zones
    const unit = unitOf(unitId);
    if (!unit) return;
    if (session.current.mode === 'dental' && session.current.dentalStage === 'area') return addTip(unit, point, normal);
    const contact: SupportPoint = {
      id: `manual-${crypto.randomUUID()}`,
      regionId: -1,
      position: inverseTransformPoint(unit.transform, point),
      normal: inverseTransformDirection(unit.transform, normal),
      source: 'interior',
    };
    const commands: SceneCommand[] = unit.supports ? [] : [{
      type: 'supports/set', unitId, supports: { kind: 'live', data: { transform: { position: [...unit.transform.position], rotation: [...unit.transform.rotation] } } },
    }];
    dispatch({ type: 'batch', commands: [...commands, { type: 'manual/add', unitId, point: contact }] });
    /*
     * NOT "Support added." YET. The scene holds it at once, but its build lands ~5 s later and may leave it out, so the
     * ring is held open and the words wait for that build (App.tsx, `addOutcome`). Saying "added" here is how a click
     * that came to nothing read as a slow one, and the operator clicked again (owner's review, 2026-12-02).
     */
    setAdded((current) => ({ unitId, point: contact.position, normal: contact.normal, seq: (current?.seq ?? 0) + 1, pending: true, contactId: contact.id }));
    holdEdit({ unitId, contactId: contact.id, position: contact.position, kind: 'add' });
    if (!noteAdded(unitId, contact.position)) setStatus(normal[1] > 0 ? 'Adding a support on a top face: it grows from below…' : 'Adding a support…');
  }, [addTip, dispatch, holdEdit, noteAdded, scene, session, setAdded, setStatus]);

  // A removal is exact: the manual support itself, or the automatic contact's id. Click reach only decides which support a click on the model hits.
  const removeOne = useCallback((unit: PrintUnit, contactId: string) => {
    dispatch({ type: 'batch', commands: deleteCommands(unit, [contactId]) });
    setStatus('Removed 1 support; removals persist through regeneration.', { n: 1 }, 'Removed {n} supports; removals persist through regeneration.');
  }, [dispatch, setStatus]);

  const eraseNear = useCallback((unit: PrintUnit, local: Vector) => {
    const radius = resolveSettings(unit.settings).eraseRadius;
    const hit = contactToRemove(contactsOf(unit), local, radius);
    if (!hit) return setStatus('No support here: click a support, or the model within {radius} mm of one.', { radius });
    removeOne(unit, hit.id);
  }, [contactsOf, removeOne, setStatus]);

  const onRemoveContact = useCallback((unitId: string, contactId: string) => {
    if (session.current.mode === 'zones') return;
    const unit = unitOf(unitId);
    if (unit && contactsOf(unit).some((candidate) => candidate.id === contactId)) removeOne(unit, contactId);
  }, [contactsOf, removeOne, scene, session]);

  const onEditMiss = useCallback(() => {
    const message = missStatus(session.current);
    if (message) setStatusMessage(message);
  }, [session, setStatusMessage]);

  /** Step 2, Select → Click: the tip nearest the click within Click reach is picked (or unpicked). */
  const onPickTip = useCallback((unitId: string, point: Vector) => {
    const unit = unitOf(unitId);
    if (!selectsTips(session.current) || !unit || unit.id !== scene.current.activeUnitId) return;
    const local = inverseTransformPoint(unit.transform, point);
    const hit = contactToRemove(contactsOf(unit), local, resolveSettings(unit.settings).eraseRadius);
    if (!hit) return onEditMiss();
    send({ type: 'toggleContact', id: hit.id });
  }, [contactsOf, onEditMiss, scene, send, session]);

  const onErase = useCallback((unitId: string, point: Vector) => {
    if (session.current.mode === 'zones') return;
    const unit = unitOf(unitId);
    if (unit) eraseNear(unit, inverseTransformPoint(unit.transform, point));
  }, [eraseNear, scene, session]);

  /**
   * A TIP DROPPED SOMEWHERE ELSE ON THE MODEL. `tipMove.ts` owns the decision; this is the
   * dispatch, and the one thing it adds is that THE SELECTION FOLLOWS THE TIP.
   *
   * An automatic tip comes out of the move with a fresh `manual-...` id, so a SELECTED one would
   * otherwise drop out of the selection, and the operator would watch it empty itself for no reason
   * they can see. A tip dragged without being selected (round 42) stays unselected: the map below
   * only renames an id that was in the selection.
   *
   * `restoreSelection` rather than two toggles: it sets the selection to exactly these ids, so a
   * multi-selection keeps its other members and the old id cannot be left behind as a stale entry.
   */
  const onMoveTip = useCallback((unitId: string, pointId: string, point: Vector, normal: Vector) => {
    if (session.current.mode === 'zones') return;
    const unit = unitOf(unitId);
    // The tip can have gone between the press and the drop: a rebuild, or the other hand.
    if (!unit || !contactsOf(unit).some((contact) => contact.id === pointId)) return;
    const to = { position: inverseTransformPoint(unit.transform, point), normal: inverseTransformDirection(unit.transform, normal) };
    const { commands, selectId } = moveCommands(unit, pointId, to, () => `manual-${crypto.randomUUID()}`);
    dispatch({ type: 'batch', commands });
    if (selectId !== pointId) {
      send({ type: 'restoreSelection', ids: [...session.current.selection].map((id) => (id === pointId ? selectId : id)) });
    }
    /*
     * NOT "Support moved." YET (cia 2026-12-05, MD-07), for the reason Add waits: the build may leave the tip out at its
     * new spot, and the old one is already gone. The edit is held at `to.position`, the very value dispatched, because a
     * moved hand tip keeps its id and only its position tells the build that made it from an older one.
     */
    setAdded((current) => ({ unitId, point: to.position, normal: to.normal, seq: (current?.seq ?? 0) + 1, pending: true, contactId: selectId }));
    holdEdit({ unitId, contactId: selectId, position: to.position, kind: 'move' });
    setStatus('Moving the support…');
  }, [contactsOf, dispatch, holdEdit, scene, send, session, setAdded, setStatus]);

  /**
   * A DRAG THAT CHANGED NOTHING STILL SAYS SOMETHING. Releasing off the model cancels by design - the
   * last valid point on the way off a model is the silhouette edge, the worst place in the scene for
   * a support - but "by design" is invisible from the operator's side, where it looks exactly like a
   * gesture the app missed.
   */
  const onMoveTipCancelled = useCallback(() => {
    setStatus('Support left where it was: a tip moves only onto the model.');
  }, [setStatus]);

  const onToggleContact = useCallback((unitId: string, contactId: string) => {
    if (!selectsTips(session.current) || unitId !== scene.current.activeUnitId) return;
    const unit = unitOf(unitId);
    // A support deleted a moment ago can still be under the cursor until the mesh rebuilds.
    if (!unit || !contactsOf(unit).some((contact) => contact.id === contactId)) return;
    send({ type: 'toggleContact', id: contactId });
  }, [contactsOf, scene, send, session]);

  // `addTip` is not returned: Step 2's Add reaches it through `onAddContact`, which is the only caller
  // and the only thing that knows the stage. Exporting it would invite a second way in.
  return { onAddContact, onRemoveContact, onEditMiss, onPickTip, onErase, onToggleContact, onMoveTip, onMoveTipCancelled };
}
