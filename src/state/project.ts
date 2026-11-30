import type { PlacementResult, Region, SupportPoint, TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { contactsHiddenByMarkers, rekeyPoints, remapDeleted } from '@mixo-geocore/host/supports/contactEdits';
import { defaultSupportSettings, parseShapeOverride, type ShapeOverride } from '@mixo-geocore/host/core/supports/settings';
import { migrateOverhangAngle } from './overhangMigration';
import type { ZoneStamp } from '@mixo-geocore/host/core/supports/zones';
import type { DentalAllowStamp, DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import { UNSAVED_TUNING, parseDentalTuning } from '@mixo-geocore/host/dental/tuning';
import { DEFAULT_PROFILE_ID, allAlignerProfiles, profileData } from '@mixo-geocore/host/dental/alignerProfiles';
import type { ModelTransform } from '@mixo-geocore/host/state/transform';
import { normalizeDentureState, type DentureState } from '../denture/state/dentureState';
import { normalizeDrawnRim, type DentureDrawnRim } from '../denture/state/dentureRim';
import { normalizeFlip, type DentureFlip } from '../denture/state/caseFlip';
import type { SurfaceAnchor, SurfacePath } from '../core/surfacePath/path';
import type { ImportDiagnosis } from './diagnosis';
import { TOOL_ORDER } from './tools';
import { stamped, type Revisions } from './revisions';
import { reorients } from './rotation';

export { identityTransform } from '@mixo-geocore/host/state/transform';

/**
 * The settings contract is intentionally open until the complete support-settings
 * model is introduced. Values must remain structured-cloneable state.
 */
export type JSONPrimitive = string | number | boolean | null;
export type JSONValue = JSONPrimitive | JSONValue[] | { [key: string]: JSONValue };
export type JSONObject = { [key: string]: JSONValue };

export type SupportSettings = JSONObject & { preset?: string };

/** A serializable representation of geometry derived from support contacts. */
export interface SupportMesh {
  kind: string;
  data: JSONObject;
}

export interface PrintUnit {
  id: string;
  name: string;
  /** Imported model geometry; the scene owns a private copy that commands never mutate. */
  source: TriangleMesh;
  /**
   * WHAT FILE THIS CAME FROM, recorded at import and carried, because the `File` is released the
   * moment it has been read - by the time a card wants to show "18.7 MB" there is nothing left to
   * ask. Owner, 2026-11-18: *"instead of triangles, show dimensions and file size"*.
   *
   * THREE FACTS, NOT ONE, and the other two are not speculation. `bytes` is what the card shows;
   * `name` and `modified` are what a restored deck compares against the file still on disk, to tell
   * "the same file" from "a file that has been re-exported since". Recording only the size now
   * would mean re-importing every case to get the rest later.
   *
   * `bytes` is the FILE's size, not the mesh's cost in memory: an 18.7 MB STL is ~6.4 MiB once
   * welded (`src/items/deckBudget.ts`). The two are different facts - the card shows the one a lab
   * recognises off a folder listing, and the deck's budget line shows the other once for the case.
   *
   * Optional: a unit from a project saved before this existed has none, and deriving one from the
   * mesh would be a guess printed as a fact.
   */
  file?: { readonly name: string; readonly bytes: number; readonly modified: number };
  transform: ModelTransform;
  settings: SupportSettings;
  placement?: PlacementResult;
  supports?: SupportMesh;
  manual: SupportPoint[];
  /** Exact removals by contact ID: each hides one automatic contact and nothing else. */
  deleted: string[];
  /** Ordered brush stamps of no-support zones (the last covering stamp wins); automatic contacts inside are dropped. */
  zones: ZoneStamp[];
  /** Accepted local dental footprint and its ordered allow/erase edits; absent until the workflow is approved. */
  dental?: DentalPolicy;
  /** A denture unit's accepted policy (src/denture/state/dentureState.ts); absent on any other unit. */
  denture?: DentureState;
  /** The rim the operator drew on a denture; it replaces the detected rim in every denture job (src/denture/state/dentureRim.ts). */
  dentureRim?: DentureDrawnRim;
  /** The sides the operator turned round on this denture scan (src/denture/state/caseFlip.ts). */
  dentureFlip?: DentureFlip;
  /**
   * The rim the operator is drawing by hand because detection found none (Step 1's rim define mode).
   * Scene state, so the ordinary snapshot history undoes each anchor.
   *
   * IT IS SAVED WITH THE PROJECT, and `normalizeUnit` validates it on the way back in. This comment
   * used to say the opposite - that the draft was not written to the file - which was never true:
   * `normalizeUnit` spreads the unit whole and `encodeProject` serialises what it returns, so the
   * draft went into every saved file and came back with none of the checks `rim/set` insists on.
   * Saving it is the right behaviour now that Step 1 can reopen the drawing, so what changed is the
   * validation and this sentence, not the file format.
   */
  rimDraft?: SurfacePath;
  /**
   * THE PRINT ANGLE WAS CHOSEN BY HAND (UX sweep D6; Fable and Codex agreed). The pose itself is the transform; this
   * says the operator chose it, so a reopen keeps it instead of turning the model to the automatic pick, and Auto-gen
   * does not run over it. Set with the turn it describes (one undo step); cleared when an automatic pose is taken
   * again. Absent means automatic, which is what every project saved before it reads as.
   */
  orientChosen?: 'hand';
  /**
   * "ANY MODEL" - NOT DENTAL WORK, AND NO TYPE (owner, 2026-11-30; Fable and Codex round 23, `src/anyModel/README.md`).
   * `'any'` is the card's answer; `'flat'` says the model has also been laid on its largest flat face, which is the
   * card's Angle mark. It is ON THE UNIT, not in the deck's per-card answers, because those are type ids that the dental
   * steps read (`isDentureJob` throws on one it does not know) - and so a reopened project still knows the answer.
   * Absent means a dental card or an unanswered one, which is what every project saved before it reads as.
   */
  anyModel?: 'any' | 'flat';
  /**
   * The draft is a TRACE OF THE DETECTED RIM THAT NOBODY HAS TOUCHED, not the operator's own drawing.
   *
   * WHY THIS HAD TO BE RECORDED RATHER THAN GUESSED. Draw the rim seeds the draft from detection, and
   * `rim/clear` runs on Clear and Done only - so after Cancel the seed stays, and re-orienting to a
   * DIFFERENT rim left Draw the rim opening on a loop that traced the rim it had replaced. Every fix
   * that works it out afterwards needs a threshold ("is this draft near enough to the new rim?"), and
   * clearing it unasked would silently destroy hand work, which is the `f10b512` class and worse than
   * the staleness. So the one fact nobody can recover later is stored when it is still known: the
   * first operator edit dispatches `rim/set` WITHOUT this flag and the draft becomes theirs for good.
   *
   * Absent on projects saved before this existed, which reads as "the operator's" - the safe default,
   * since it only ever withholds the automatic re-trace.
   */
  rimDraftSeeded?: boolean;
  /**
   * WHICH TOOL'S WORK IS NEWER THAN WHICH, so the rail can say "out of date" instead of throwing the
   * work away (`src/deck/revisions.ts`). One counter per unit; a tool is stale when its number is
   * below the newest revision anywhere ABOVE it in the chain - not merely below its neighbour's,
   * which is the bug that module fixed and this sentence used to restate.
   *
   * Saved, because the deck is where a reopened project is read: without it, a model that WAS
   * oriented would come back with Rim greyed and the operator told to do work they already did.
   * `normalizeUnit` drops a malformed record rather than refusing the file, for the same reason as
   * `diagnosis` - these numbers drive a label on a rail, not geometry handed to the engine.
   */
  revisions?: Revisions;
  /**
   * WHAT THE IMPORTER FOUND IN `source`, kept so the Items row can say it without re-running
   * `diagnose_mesh` on every render. Absent on a unit imported before the verdict existed, and on
   * one that never went through the import worker.
   *
   * It describes the mesh AS IMPORTED. Moving, rotating, arranging or supporting a unit cannot
   * change it, so no command touches it; a repair is the one thing that may replace it, because a
   * repair is the one thing that replaces `source`.
   */
  diagnosis?: ImportDiagnosis;
  /**
   * Per-support settings by exact contact id (automatic or manual): only the keys the user set.
   * A support without an entry follows `settings`; adding a support creates none.
   */
  contactSettings: ContactSettings;
}

export type ContactSettings = Record<string, ShapeOverride>;

export interface PrintScene {
  units: PrintUnit[];
  selectedUnitIds: string[];
  activeUnitId?: string;
}

export const emptyScene: PrintScene = {
  units: [],
  selectedUnitIds: [],
};

export type SceneCommand =
  | { type: 'batch'; commands: SceneCommand[] }
  /** `owned`: the caller hands the unit's mesh arrays over (nothing else holds them), so they are not copied. */
  | { type: 'unit/add'; unit: PrintUnit; owned?: boolean }
  | { type: 'unit/remove'; unitId: string }
  /** Puts one unit back exactly as given (matched by id); the rest of the plate is untouched. */
  | { type: 'unit/restore'; unit: PrintUnit }
  | { type: 'supports/clear-manual'; unitId: string }
  | { type: 'supports/set'; unitId: string; placement?: PlacementResult; supports?: SupportMesh }
  | { type: 'supports/remove'; unitId: string }
  | { type: 'selection/set'; unitIds: string[]; activeUnitId?: string }
  | { type: 'transform/set'; unitId: string; transform: ModelTransform }
  | { type: 'settings/set'; unitId: string; settings: SupportSettings }
  | { type: 'manual/add'; unitId: string; point: SupportPoint }
  | { type: 'manual/remove'; unitId: string; pointId: string }
  /**
   * A manual tip moves, KEEPING ITS ID - which is the whole reason this exists rather than the
   * delete-and-add this app could already express. `contactSettings` is keyed by id, so the settings
   * the operator gave that one support travel with it instead of being quietly reset, and the drag
   * is one entry on the history rather than two. What a drag MEANS is decided in `supports/tipMove.ts`.
   */
  | { type: 'manual/move'; unitId: string; pointId: string; position: [number, number, number]; normal: [number, number, number] }
  | { type: 'deletion/add'; unitId: string; pointIds: string[] }
  /** A fresh placement's re-keyed hand work (see `rekeyHandWork`): removals and per-support settings together. */
  | { type: 'handWork/set'; unitId: string; deleted: string[]; contactSettings: ContactSettings }
  | { type: 'zones/add'; unitId: string; stamps: ZoneStamp[] }
  | { type: 'zones/clear'; unitId: string }
  | {
    type: 'dental/set'; unitId: string; policy: DentalPolicy;
    /**
     * The FOOTPRINT IS UNCHANGED: this dispatch only replaces the policy's settings (the Tree and
     * Braces toggles). Said by the caller because the reducer cannot tell: `cloneDentalPolicy`
     * rebuilds the rim, so the stored rim is never the same object as the incoming one and an
     * identity check here is always false. Without it, flicking a toggle at Step 3 marked the
     * supports out of date over a change that never moved the area they were built from.
     */
    settingsOnly?: true;
  }
  | { type: 'dental/stamps/add'; unitId: string; stamps: DentalAllowStamp[] }
  | { type: 'dental/clear'; unitId: string }
  /**
   * The whole drawn rim at once. One command for every edit - placing, moving, inserting, removing,
   * closing, opening - because `src/core/surfacePath` has already worked out the new path and the scene
   * only has to hold it. One edit is then one undo step by construction, with nothing to coalesce.
   */
  /** `seeded`: this path is a trace of the detected rim, not the operator's work (see `rimDraftSeeded`). */
  | { type: 'rim/set'; unitId: string; path: SurfacePath; seeded?: boolean }
  | { type: 'rim/clear'; unitId: string }
  /** Records whether the unit's print angle is the operator's own choice (`orientChosen`). */
  | { type: 'unit/orientChosen'; unitId: string; hand: boolean }
  /** "Any model" on this card (`'any'`), laid flat too (`'flat'`), or not (`undefined`) - see `PrintUnit.anyModel`. */
  | { type: 'unit/anyModel'; unitId: string; anyModel: 'any' | 'flat' | undefined }
  /** A denture unit's policy (Step 1 accept, the model-landing allow list, the denture settings). */
  | { type: 'denture/set'; unitId: string; denture: DentureState }
  | { type: 'denture/clear'; unitId: string }
  /** A denture's drawn rim, which replaces the detected one (`undefined`: back to the detected rim). */
  | { type: 'dentureRim/set'; unitId: string; rim: DentureDrawnRim | undefined }
  /** A denture's case flip (`undefined`: the detector's sides). */
  | { type: 'dentureFlip/set'; unitId: string; flip: DentureFlip | undefined }
  /** Gives each named support the patch's keys on top of its own (one history step for all of them). */
  | { type: 'contactSettings/set'; unitId: string; contactIds: string[]; patch: ShapeOverride }
  /** The named supports follow the object's settings again. */
  | { type: 'contactSettings/reset'; unitId: string; contactIds: string[] };

export function reduceScene(scene: PrintScene, command: SceneCommand): PrintScene {
  switch (command.type) {
    case 'batch':
      return command.commands.reduce(reduceScene, scene);
    case 'unit/add':
      return { ...scene, units: [...scene.units, normalizeUnit(command.unit, !command.owned)] };
    /*
     * ONE FILE PUT BACK AS IT WAS, the rest of the plate untouched - Edit's Discard changes and a detour's Cancel
     * (UX sweep D4, 2026-11-29). Restoring the whole scene snapshot rolled back the supports Auto-gen had landed on
     * OTHER cards while this one was open, though those cards still read done.
     */
    case 'unit/restore':
      return scene.units.some((unit) => unit.id === command.unit.id)
        ? { ...scene, units: scene.units.map((unit) => (unit.id === command.unit.id ? command.unit : unit)) }
        : scene;
    case 'unit/remove': {
      if (!scene.units.some((unit) => unit.id === command.unitId)) return scene;
      const remaining = {
        ...scene,
        units: scene.units.filter((unit) => unit.id !== command.unitId),
        selectedUnitIds: scene.selectedUnitIds.filter((id) => id !== command.unitId),
      };
      return scene.activeUnitId === command.unitId ? withoutActiveUnit(remaining) : remaining;
    }
    case 'supports/clear-manual':
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, manual: [], deleted: [], contactSettings: {} }));
    case 'selection/set': {
      /*
       * A SELECTION NAMES UNITS THAT EXIST. Ids for units that have left the scene are dropped here
       * rather than trusted, because the caller is a click handler and clicks arrive in orders
       * nobody designed: Remove's press used to bubble to the row's own select handler, so the id
       * of the unit just deleted was dispatched as the ACTIVE one. Downstream that is not a cosmetic
       * wrong highlight - `activeUnitChanged` with no id switches the edit session off, which on a
       * live dental case took the finished list with it.
       *
       * Guarded here as well as at the button: the button fixes that press, this fixes the class.
       */
      const has = (unitId: string) => scene.units.some((unit) => unit.id === unitId);
      const selectedUnitIds = command.unitIds.filter(has);
      const active = command.activeUnitId !== undefined && has(command.activeUnitId) ? command.activeUnitId : undefined;
      return active === undefined
        ? { ...withoutActiveUnit(scene), selectedUnitIds }
        : { ...scene, selectedUnitIds, activeUnitId: active };
    }
    case 'supports/set':
      return updateUnit(scene, command.unitId, (unit) => {
        const supports = command.supports === undefined ? undefined : normalizeSupportMesh(command.supports);
        return withRevisions({
          ...unit,
          placement: command.placement === undefined ? undefined : normalizePlacement(command.placement),
          supports,
        // A build that cleared the supports is not an acceptance of them: the same command carries
        // both, so which one it is depends on what arrived.
        }, stamped(unit.revisions, 'supports', supports !== undefined));
      });
    case 'supports/remove':
      return updateUnit(scene, command.unitId, ({ placement: _placement, supports: _supports, ...unit }) =>
        withRevisions(unit, stamped(unit.revisions, 'supports', false)));
    case 'transform/set':
      return updateUnit(scene, command.unitId, (unit) => {
        const transform = cloneTransform(command.transform);
        /*
         * ORIENTING IS A ROTATION CHANGE, not any transform change. `transform/set` also carries
         * ordinary moves, and stamping on those would mark the rim and the area out of date every
         * time the operator nudged a model across the view - work the move did not affect.
         */
        /*
         * A TURN ABOUT THE PLATE'S VERTICAL DATES NOTHING, and stamping it was a contradiction the
         * moment this reducer started KEEPING the supports through one.
         *
         * The stamp predates that rule, and with it the unit read: supports kept, status line
         * saying "Object moved with its supports" - and `supportsNeedReplanting` true, so the
         * EXPORT refused them with "planted before the model was turned, so they would not hold".
         * The app disagreed with itself about the same spin, and only the export said so, at the
         * end. A vertical turn does not move the model relative to gravity and does not touch the
         * mesh, so neither the supports nor the rim nor the area are out of date: nothing is
         * stamped. (`rigidMove.keepsBuild` ignores `revisions` anyway, and now has less to ignore.)
         */
        if (!reorients(unit.transform.rotation, transform.rotation)) return withRevisions({ ...unit, transform }, unit.revisions);
        const marks = stamped(unit.revisions, 'orient', true);
        /*
         * A RE-ORIENT TAKES THE SUPPORTS WITH IT, and this is the ONLY place that decides it, which
         * is the point: every door into a rotation - Back into Step 1, the rotate gizmo, the
         * print-angle tilt, the denture's accept - arrives at this command, so none of them can
         * forget. Before this, a turn only STAMPED the supports as dated and the export refused at
         * the very end, so an operator could work for minutes on supports belonging to a pose that
         * no longer existed. Owner's ruling, `docs/design.md#2026-11-18-card-deck-plan` ruling 1.
         *
         * `reorients` SPARES A SPIN about the plate's vertical, which leaves the build valid and is
         * proved so on a real scan - see `src/state/rotation.ts` for why that exception exists and
         * what breaks without it.
         *
         * THE HAND WORK GOES TOO, deliberately rather than as collateral. `manual`, `deleted` and
         * `contactSettings` are keyed to the POSITIONS of the supports being removed, so keeping
         * them would leave edits pointing at nothing - and silently re-keying them onto whatever the
         * next build happens to place is the defect class this deletes outright.
         *
         * THE PAINTED AREA STAYS. `dental.stamps` are marks on the MESH, which did not move; the
         * `orient` stamp above dates the area DERIVED from them, which is what the staleness model
         * is for (`keptDentalWork` in `src/dental/flow.ts` carries that story).
         */
        const { placement: _placement, supports: _supports, ...rest } = unit;
        return withRevisions({ ...rest, transform, manual: [], deleted: [], contactSettings: {} }, stamped(marks, 'supports', false));
      });
    case 'settings/set':
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, settings: normalizeJsonObject(command.settings) as SupportSettings }));
    case 'manual/add':
      return updateUnit(scene, command.unitId, (unit) => ({
        ...unit,
        manual: [...unit.manual, cloneJsonValue(command.point) as unknown as SupportPoint],
      }));
    case 'manual/remove':
      return updateUnit(scene, command.unitId, (unit) => ({
        ...unit,
        manual: unit.manual.filter((point) => point.id !== command.pointId),
        contactSettings: withoutEntries(unit.contactSettings, [command.pointId]),
      }));
    case 'manual/move': {
      /*
       * AN ID THAT IS NOT THERE CHANGES NOTHING, deliberately. A drag whose tip was removed while it
       * was in the air - by a rebuild, or by the other hand - would otherwise add a history entry
       * that moved nothing, and the operator's next Undo would appear to do nothing at all.
       */
      const held = scene.units.find((unit) => unit.id === command.unitId);
      if (!held?.manual.some((point) => point.id === command.pointId)) return scene;
      return updateUnit(scene, command.unitId, (unit) => ({
        ...unit,
        manual: unit.manual.map((point) => (point.id === command.pointId
          ? { ...point, position: [...command.position] as [number, number, number], normal: [...command.normal] as [number, number, number] }
          : point)),
      }));
    }
    case 'deletion/add':
      return updateUnit(scene, command.unitId, (unit) => ({
        ...unit,
        deleted: [...unit.deleted, ...new Set(command.pointIds.filter((id) => !unit.deleted.includes(id)))],
        contactSettings: withoutEntries(unit.contactSettings, command.pointIds),
      }));
    case 'handWork/set':
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, deleted: [...new Set(command.deleted)], contactSettings: normalizeContactSettings(command.contactSettings) }));
    case 'zones/add':
      if (command.stamps.length === 0) return scene;
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, zones: [...unit.zones, ...(cloneJsonValue(command.stamps) as unknown as ZoneStamp[])] }));
    case 'zones/clear':
      if (scene.units.find((unit) => unit.id === command.unitId)?.zones.length === 0) return scene;
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, zones: [] }));
    case 'dental/set':
      return updateUnit(scene, command.unitId, (unit) => {
        const dental = cloneDentalPolicy(command.policy, unit.source);
        /*
         * THE RIM AND THE AREA ARE ONE ACCEPTANCE, so they take one revision together. They were two
         * numbers, and the rim's was never written for a rim that existed: a DETECTED rim arrives
         * inside this policy and never passes through `rim/set` at all, so Rim could not read stale
         * while Area did - although a re-orient dates both equally.
         *
         * `settingsOnly` is the caller saying the footprint did not move. A retune DOES move it (it
         * replaces `region`), so only the Tree/Braces toggle passes the flag.
         */
        const marks = command.settingsOnly === true
          ? unit.revisions
          : stamped(stamped(unit.revisions, 'rim', true), 'area', true);
        return withRevisions({ ...unit, dental }, marks);
      });
    case 'dental/stamps/add':
      if (command.stamps.length === 0) return scene;
      // PAINTING THE AREA IS CHANGING THE AREA, so the supports built from the old one are out of
      // date. Leaving this unstamped would let an operator paint a new region and keep looking at
      // supports that know nothing about it, with the rail saying everything was fine.
      return updateUnit(scene, command.unitId, (unit) => unit.dental === undefined
        ? unit
        : withRevisions(
          { ...unit, dental: { ...unit.dental, stamps: [...unit.dental.stamps, ...command.stamps.map(cloneDentalStamp)] } },
          // The paint changes the area but not the rim it was measured from, so only the area moves.
          stamped(unit.revisions, 'area', true),
        ));
    case 'dental/clear':
      return updateUnit(scene, command.unitId, ({ dental: _dental, ...unit }) =>
        withRevisions(unit, stamped(unit.revisions, 'area', false)));
    case 'rim/set': {
      const path = cloneSurfacePath(command.path);
      // An empty drawing is no drawing: holding one would leave the mode's keys enabled over nothing.
      if (path.anchors.length === 0) return reduceScene(scene, { type: 'rim/clear', unitId: command.unitId });
      /*
       * NO REVISION HERE. A DRAFT IS NOT ACCEPTED WORK, and stamping it was wrong twice over:
       *   - This fires on EVERY anchor press and drag, so re-opening a closed rim and nudging one
       *     point marked the area out of date - then Cancel keeps the draft (by design) and the mark
       *     stayed for ever, over a drawing that was never applied.
       *   - The number did not survive anyway: `onRimDone` dispatches `dental/set` and `rim/clear` in
       *     one batch, so the rim's revision was written and then deleted in the same step.
       * The rim is accepted when it is promoted into `unit.dental`, which is where it is stamped.
       */
      // Any set WITHOUT `seeded` is an operator edit, so the flag goes: the drawing is theirs now.
      return updateUnit(scene, command.unitId, ({ rimDraftSeeded: _was, ...unit }) =>
        ({ ...unit, rimDraft: path, ...(command.seeded ? { rimDraftSeeded: true } : {}) }));
    }
    case 'unit/orientChosen':
      return updateUnit(scene, command.unitId, ({ orientChosen: _was, ...unit }) => (command.hand ? { ...unit, orientChosen: 'hand' as const } : unit));
    case 'unit/anyModel':
      return updateUnit(scene, command.unitId, ({ anyModel: _was, ...unit }) => (command.anyModel ? { ...unit, anyModel: command.anyModel } : unit));
    case 'rim/clear':
      return updateUnit(scene, command.unitId, ({ rimDraft: _rimDraft, rimDraftSeeded: _seeded, ...unit }) => unit);
    case 'denture/set':
      return updateUnit(scene, command.unitId, (unit) => ({ ...unit, denture: normalizeDentureState(command.denture) }));
    case 'denture/clear':
      return updateUnit(scene, command.unitId, ({ denture: _denture, ...unit }) => unit);
    case 'dentureFlip/set':
      return updateUnit(scene, command.unitId, ({ dentureFlip: _was, ...unit }) => (command.flip ? { ...unit, dentureFlip: normalizeFlip(command.flip) } : unit));
    case 'dentureRim/set':
      return updateUnit(scene, command.unitId, ({ dentureRim: _was, ...unit }) => (command.rim ? { ...unit, dentureRim: normalizeDrawnRim(command.rim) } : unit));
    case 'contactSettings/set': {
      const patch = parseShapeOverride(command.patch);
      const unit = scene.units.find((candidate) => candidate.id === command.unitId);
      if (!unit || Object.keys(patch).length === 0) return scene;
      const live = liveContactIds(unit);
      const ids = command.contactIds.filter((id) => live.has(id));
      if (ids.length === 0) return scene;
      const contactSettings = { ...unit.contactSettings };
      for (const id of ids) contactSettings[id] = { ...contactSettings[id], ...patch };
      return updateUnit(scene, unit.id, () => ({ ...unit, contactSettings }));
    }
    case 'contactSettings/reset': {
      const unit = scene.units.find((candidate) => candidate.id === command.unitId);
      if (!unit) return scene;
      const contactSettings = withoutEntries(unit.contactSettings, command.contactIds);
      if (contactSettings === unit.contactSettings) return scene;
      return updateUnit(scene, unit.id, () => ({ ...unit, contactSettings }));
    }
  }
}

/** Ids of the supports the unit has now: automatic ones not removed, and manual ones. */
function liveContactIds(unit: PrintUnit): Set<string> {
  const deleted = new Set(unit.deleted);
  return new Set([...(unit.placement?.points ?? []).map((point) => point.id).filter((id) => !deleted.has(id)), ...unit.manual.map((point) => point.id)]);
}

function withoutEntries(contactSettings: ContactSettings, ids: readonly string[]): ContactSettings {
  if (!ids.some((id) => id in contactSettings)) return contactSettings;
  const gone = new Set(ids);
  return Object.fromEntries(Object.entries(contactSettings).filter(([id]) => !gone.has(id)));
}

/**
 * A unit with its tool revisions set, or with the field GONE when there are none. `revisions: undefined`
 * would serialise as a present key holding nothing, and `normalizeUnit` treats an empty record as
 * absent - so writing it that way would make a saved project differ from the scene it came from.
 */
function withRevisions(unit: PrintUnit, revisions: Revisions | undefined): PrintUnit {
  if (revisions === undefined) {
    const { revisions: _gone, ...rest } = unit;
    return rest;
  }
  return { ...unit, revisions };
}

function updateUnit(scene: PrintScene, unitId: string, update: (unit: PrintUnit) => PrintUnit): PrintScene {
  const index = scene.units.findIndex((unit) => unit.id === unitId);
  if (index < 0) return scene;

  const units = [...scene.units];
  units[index] = update(scene.units[index]);
  return { ...scene, units };
}

function cloneTransform(transform: ModelTransform): ModelTransform {
  return {
    position: normalizeVector(transform.position, 'transform.position'),
    rotation: normalizeVector(transform.rotation, 'transform.rotation'),
  };
}

function withoutActiveUnit(scene: PrintScene): PrintScene {
  const { activeUnitId: _activeUnitId, ...withoutActive } = scene;
  return withoutActive;
}

/** Produces an independent, validated scene suitable for a history snapshot. */
export function normalizeScene(scene: PrintScene): PrintScene {
  return {
    units: scene.units.map((unit) => normalizeUnit(unit)),
    selectedUnitIds: scene.selectedUnitIds.map((id) => normalizeString(id, 'selected unit id')),
    ...(scene.activeUnitId === undefined ? {} : { activeUnitId: normalizeString(scene.activeUnitId, 'active unit id') }),
  };
}

export function serializeScene(scene: PrintScene): string {
  return JSON.stringify(normalizeScene(scene), sceneJsonReplacer);
}

export function deserializeScene(serialized: string): PrintScene {
  return normalizeScene(JSON.parse(serialized, sceneJsonReviver) as PrintScene);
}

/*
 * A MESH IS WRITTEN AS BYTES, NOT AS A LIST OF NUMBERS, AND THAT WAS A CRASH.
 *
 * This used to be `values: Array.from(value)`, which turns every vertex into decimal TEXT:
 * `JSON.stringify` then writes about 10-18 characters per float where the float is 4 bytes. One
 * 374k-triangle aligner came to roughly 18.5 MB of string, so a case reached V8's ~512 MB maximum
 * string length at about **29 models** - and the failure is the worst kind this app has. The
 * operator saves at the end of a long session, the tab dies with a string-length error nobody can
 * act on, and every hand edit goes with it.
 *
 * Base64 of the raw bytes is 4 characters per 3 bytes: about 5.3 characters per float against 10-18,
 * so the same aligner is ~9 MB and the ceiling moves to about **57 models**. It is also far faster
 * to read back - one decode instead of a million `parseFloat`s.
 *
 * DEBT, WRITTEN DOWN RATHER THAN LEFT SILENT: this doubles the headroom, it does not remove the
 * ceiling. A project file is still ONE JSON string, so a 60-model case of heavy scans can still
 * reach it. The real fix is a container - JSON for the structure, mesh bytes as separate binary
 * parts - which is a format change with a migration, and is the next step when cases outgrow this.
 *
 * BYTE ORDER: the bytes are written in the platform's order. Every platform this ships to is
 * little-endian, and a project file moving between architectures is not a case this app has; if it
 * ever is, the container above is where that gets fixed too.
 */

/**
 * `btoa` takes a string, so the bytes are handed over in chunks: `String.fromCharCode(...bytes)`
 * on a real mesh is a million arguments in one call and overflows the stack.
 */
const BASE64_CHUNK = 0x8000;

function toBase64(view: Float32Array | Uint32Array | Uint8Array): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK));
  }
  return btoa(binary);
}

/** The bytes back, in a buffer of their own so a Float32Array over it is always aligned. */
function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

export function sceneJsonReplacer(_key: string, value: unknown): unknown {
  if (value instanceof Float32Array) return { $printSceneType: 'Float32Array', b64: toBase64(value) };
  if (value instanceof Uint32Array) return { $printSceneType: 'Uint32Array', b64: toBase64(value) };
  if (value instanceof Uint8Array) return { $printSceneType: 'Uint8Array', b64: toBase64(value) };
  return value;
}

export function sceneJsonReviver(_key: string, value: unknown): unknown {
  if (!isTypedArrayEncoding(value)) return value;
  /*
   * BOTH FORMATS ARE READ, and the old one is not a fallback to be removed later: every project
   * file already on a customer's disk holds `values`, and a saved case is the work of a day.
   */
  if (value.values !== undefined) {
    if (value.$printSceneType === 'Float32Array') return new Float32Array(value.values);
    return value.$printSceneType === 'Uint32Array' ? new Uint32Array(value.values) : new Uint8Array(value.values);
  }
  /*
   * NO FALLBACK HERE, AND THE `?? ''` THAT WAS HERE WAS A SILENT DATA LOSS.
   *
   * A node that claims to be a Float32Array and carries no payload - truncated, hand-edited, written
   * by a build that spelled it differently - became an EMPTY array. Nothing downstream caught it:
   * `assertSoundMeshes` checks `instanceof` and `length % 3`, and zero passes both. The project
   * opened with no error at all, the card was a blank frame for ever, and the budget line counted
   * the unit as nothing. A refusal the operator can act on beats a case that opens empty.
   */
  if (typeof value.b64 !== 'string') throw new TypeError(`${value.$printSceneType} entry has no data`);
  const bytes = fromBase64(value.b64);
  if (value.$printSceneType === 'Uint8Array') return bytes;
  return value.$printSceneType === 'Float32Array'
    ? new Float32Array(bytes.buffer, 0, bytes.byteLength / Float32Array.BYTES_PER_ELEMENT)
    : new Uint32Array(bytes.buffer, 0, bytes.byteLength / Uint32Array.BYTES_PER_ELEMENT);
}

/**
 * One-time migrations of units saved before 11.0.
 * (b) Automatic contacts were named from the turned frame while their positions are unit-local:
 * re-key them from the stored position and follow the removal list, so id and position share a
 * frame (a no-op on a unit already keyed that way).
 * (a) The retired `suppressed` list hid every contact within Remove radius of a marker, manual
 * ones included. Each marker becomes exact `deleted` ids of the automatic contacts it hid at load
 * time; manual supports it was hiding show again.
 */
function migrateRemovals(unit: PrintUnit & { suppressed?: string[] }): PrintUnit {
  const { suppressed = [], ...rest } = unit;
  if (!unit.placement) return rest;
  const { points, ids } = rekeyPoints(unit.placement.points);
  const follow = (list: readonly string[]) => list.map((id) => ids.get(id) ?? id);
  const radius = (unit.settings as { eraseRadius?: number }).eraseRadius ?? defaultSupportSettings.eraseRadius;
  const hidden = follow(contactsHiddenByMarkers(unit.placement.points, suppressed, radius));
  // A removal saved before the spots last moved matched its nearest contact on every compose;
  // match it once here so it keeps hiding that support.
  const spacing = (unit.settings as { scatterSpacing?: number }).scatterSpacing ?? defaultSupportSettings.scatterSpacing;
  const deleted = remapDeleted([...new Set([...follow(unit.deleted), ...hidden])], points, spacing / 2);
  if (ids.size === 0 && deleted.length === unit.deleted.length && deleted.every((id, i) => id === unit.deleted[i])) return rest;
  return { ...rest, placement: { ...unit.placement, points }, deleted };
}

function normalizeUnit(unit: PrintUnit, copyMesh = true): PrintUnit {
  // `diagnosis` is taken OUT of the spread rather than overridden after it. A field whose gate can
  // reject a value that is present has to be removed first: `...(ok ? { x } : {})` adds nothing on
  // the reject branch, so the bad value `...unit` already copied in would survive. Every other
  // optional field here is safe only because its `{}` branch means "the key was absent anyway".
  const { diagnosis, revisions, rimDraftSeeded, file, orientChosen, anyModel, ...rest } = unit;
  return migrateRemovals({
    ...rest,
    source: copyMesh ? cloneMesh(unit.source, 'source') : checkedMesh(unit.source, 'source'),
    id: normalizeString(unit.id, 'unit id'),
    name: normalizeString(unit.name, 'unit name'),
    transform: cloneTransform(unit.transform),
    settings: migrateOverhangAngle(normalizeJsonObject(unit.settings) as SupportSettings),
    // A loaded draft goes through the same gate as one made by `rim/set`: a file can be hand-edited
    // or written by an older build, and an unchecked path reaches the engine the moment Done is pressed.
    ...(unit.rimDraft ? { rimDraft: cloneSurfacePath(unit.rimDraft) } : {}),
    /*
     * Taken out of the spread above and gated here, like every other optional field: a project file
     * can be hand-edited, and a card that prints `NaN MB` is a card nobody trusts again. A bad value
     * is DROPPED rather than refused - these three facts are a label and a staleness check, not
     * geometry handed to the engine, so a project should still open without them.
     */
    ...(file !== null && typeof file === 'object'
      && typeof file.name === 'string'
      && Number.isFinite(file.bytes) && file.bytes >= 0
      && Number.isFinite(file.modified)
      ? { file: { name: file.name, bytes: file.bytes, modified: file.modified } } : {}),
    /*
     * REMOVED FROM THE SPREAD ABOVE FIRST, which is the only reason this line is a gate rather than
     * decoration - the warning at the top of this function, learned the hard way and then walked into
     * again here. `...(ok ? { x } : {})` adds nothing on the reject branch, so a bad value that
     * `...rest` had already copied would have survived it untouched.
     *
     * It is worth gating because the flag GRANTS PERMISSION TO REPLACE the drawing: a saved file
     * claiming it over a loop the operator drew by hand would have that work re-traced away on the
     * next entry. So it is carried only as exactly `true`, and only alongside a draft.
     */
    ...(unit.rimDraft && rimDraftSeeded === true ? { rimDraftSeeded: true as const } : {}),
    // Gated like the flag above: it grants a reopen permission to keep the pose, so only exactly 'hand' is carried.
    ...(orientChosen === 'hand' ? { orientChosen: 'hand' as const } : {}),
    // Gated the same way: only a value this version knows is carried; anything else reads as an unanswered card.
    ...(anyModel === 'any' || anyModel === 'flat' ? { anyModel } : {}),
    ...(unit.supports === undefined ? {} : { supports: normalizeSupportMesh(unit.supports) }),
    ...(unit.placement === undefined ? {} : { placement: normalizePlacement(unit.placement) }),
    manual: cloneJsonValue(unit.manual ?? []) as unknown as SupportPoint[],
    deleted: cloneJsonValue(unit.deleted ?? []) as string[],
    zones: cloneJsonValue(unit.zones ?? []) as unknown as ZoneStamp[],
    ...(unit.dental === undefined ? {} : { dental: cloneDentalPolicy(unit.dental, unit.source) }),
    ...(unit.denture === undefined ? {} : { denture: normalizeDentureState(unit.denture) }),
    ...(unit.dentureRim === undefined ? {} : { dentureRim: normalizeDrawnRim(unit.dentureRim) }),
    ...(unit.dentureFlip === undefined ? {} : { dentureFlip: normalizeFlip(unit.dentureFlip) }),
    ...diagnosisField(diagnosis, unit.source),
    ...revisionsField(revisions),
    contactSettings: normalizeContactSettings(unit.contactSettings),
  });
}

/**
 * A saved verdict, checked. A malformed one is DROPPED rather than thrown on, which is the opposite
 * of how `rimDraft` and `dental` are treated - and deliberately so. Those reach the engine, so a bad
 * one must stop the load. This is a label on a row: a project whose geometry is sound should not
 * refuse to open because a label is corrupt, and an absent verdict is an honest thing for a row to
 * say ("not diagnosed") where a half-parsed one is not.
 */
function diagnosisField(value: unknown, source: TriangleMesh): { diagnosis?: ImportDiagnosis } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const found = value as Record<string, unknown>;
  const counts = ['triangles', 'boundaryLoops', 'longestRimMm', 'nonManifoldEdges', 'bodyCount'] as const;
  const flags = ['watertight', 'windingConsistent'] as const;
  if (flags.some((key) => typeof found[key] !== 'boolean')) return {};
  if (counts.some((key) => typeof found[key] !== 'number' || !Number.isFinite(found[key]) || (found[key] as number) < 0)) return {};
  // THE STALENESS CHECK, and the reason `triangles` is in the verdict at all: a verdict describing a
  // different mesh than the one it is attached to is worse than none, because the row states it as
  // fact. Dropped, not thrown on, for the same reason as the rest of this gate.
  if (found.triangles !== source.indices.length / 3) return {};
  return {
    diagnosis: {
      triangles: found.triangles as number,
      watertight: found.watertight as boolean,
      boundaryLoops: found.boundaryLoops as number,
      longestRimMm: found.longestRimMm as number,
      nonManifoldEdges: found.nonManifoldEdges as number,
      windingConsistent: found.windingConsistent as boolean,
      bodyCount: found.bodyCount as number,
    },
  };
}

/**
 * Saved tool revisions, checked. Dropped WHOLE on anything malformed rather than per entry: the
 * numbers only mean anything RELATIVE to each other, so half a record would make the rail compare a
 * loaded number against a missing one and call sound work stale. An absent record is honest - it
 * reads as "nothing accepted yet", which is what an unreadable one tells us anyway.
 */
function revisionsField(value: unknown): { revisions?: Revisions } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const found = value as Record<string, unknown>;
  // A key that is not one of the four tools means the record was written by something else, or by a
  // build whose rail differs from this one. Either way the comparison would be against a chain this
  // build does not have.
  if (Object.keys(found).some((key) => !(TOOL_ORDER as readonly string[]).includes(key))) return {};
  const entries = Object.entries(found);
  if (entries.some(([, at]) => typeof at !== 'number' || !Number.isInteger(at) || at < 1)) return {};
  return entries.length === 0 ? {} : { revisions: Object.fromEntries(entries) as Revisions };
}

/** Saved or handed-in per-support settings, parsed; empty entries are dropped and a project from before them loads as none. */
function normalizeContactSettings(value: unknown): ContactSettings {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: ContactSettings = {};
  for (const [id, entry] of Object.entries(value)) {
    const shape = parseShapeOverride(entry);
    if (Object.keys(shape).length > 0) out[id] = shape;
  }
  return out;
}

function normalizeSupportMesh(mesh: SupportMesh): SupportMesh {
  return { kind: normalizeString(mesh.kind, 'support mesh kind'), data: normalizeJsonObject(mesh.data) };
}

function cloneMesh(mesh: TriangleMesh, label: string): TriangleMesh {
  const checked = checkedMesh(mesh, label);
  return { positions: new Float32Array(checked.positions), indices: new Uint32Array(checked.indices) };
}

/** The mesh itself after the same type check (a heavy mesh handed over is not copied). */
function checkedMesh(mesh: TriangleMesh, label: string): TriangleMesh {
  if (!(mesh.positions instanceof Float32Array) || !(mesh.indices instanceof Uint32Array)) {
    throw new TypeError(`${label} must contain typed-array mesh data`);
  }
  return mesh;
}

function normalizePlacement(placement: PlacementResult): PlacementResult {
  if (!(placement.contactPositions instanceof Float32Array) || !(placement.contactNormals instanceof Float32Array)) {
    throw new TypeError('placement must contain typed-array contact data');
  }
  return {
    points: cloneJsonValue(placement.points) as unknown as SupportPoint[],
    regions: cloneJsonValue(placement.regions) as unknown as Region[],
    contactPositions: new Float32Array(placement.contactPositions),
    contactNormals: new Float32Array(placement.contactNormals),
  };
}

function normalizeVector(vector: readonly number[], label: string): [number, number, number] {
  if (vector.length !== 3 || vector.some((value) => !Number.isFinite(value))) {
    throw new TypeError(`${label} must contain three finite numbers`);
  }
  return [vector[0], vector[1], vector[2]];
}

function normalizeString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new TypeError(`${label} must be a string`);
  return value;
}

function cloneDentalPolicy(policy: DentalPolicy, mesh: TriangleMesh): DentalPolicy {
  const { rim } = policy;
  if (!(rim.points instanceof Float32Array) || !(rim.visibilityMask instanceof Uint8Array)) throw new TypeError('dental policy must contain typed arrays');
  if (rim.points.length < 6 || rim.points.length % 3 !== 0 || !Number.isInteger(rim.visibilityResolution) || rim.visibilityResolution < 1 || rim.visibilityMask.length !== rim.visibilityResolution ** 2) {
    throw new TypeError('dental policy has invalid footprint dimensions');
  }
  const openingDirection = normalizeVector(rim.openingDirection, 'dental opening direction');
  const centroid = normalizeVector(rim.centroid, 'dental centroid');
  const tangent = normalizeVector(rim.tangent, 'dental tangent');
  const bitangent = normalizeVector(rim.bitangent, 'dental bitangent');
  const visibilityMin = normalizePair(rim.visibilityMin, 'dental visibility minimum');
  const visibilityMax = normalizePair(rim.visibilityMax, 'dental visibility maximum');
  if (visibilityMax[0] <= visibilityMin[0] || visibilityMax[1] <= visibilityMin[1]) throw new TypeError('dental visibility bounds must have area');
  for (const value of rim.points) if (!Number.isFinite(value)) throw new TypeError('dental rim points must be finite');
  // Projects saved before aligner profiles carry none: they were made with profile #1. An id no
  // profile file defines is refused (its thresholds and limits are unknown).
  const profileId = (policy as { profileId?: unknown }).profileId ?? DEFAULT_PROFILE_ID;
  if (typeof profileId !== 'string') throw new TypeError('dental aligner profile must be an id');
  // A project made with a saved aligner type whose file is gone names the file to restore (docs/TYPE-PIPELINE.md 8a;
  // the lasting fix is unit A2 - the project carries its own copy of the type).
  if (!allAlignerProfiles().some((profile) => profile.id === profileId)) {
    throw new TypeError(`unknown aligner profile '${profileId}': if it was a saved type, restore types/aligner/${profileId}.type.json and rebuild`);
  }
  profileData(profileId);
  const base: Pick<DentalPolicy, 'profileId' | 'rim' | 'stamps'> = {
    profileId,
    rim: { boundaryKind: rim.boundaryKind === 'lower-edge-loop' ? 'lower-edge-loop' : 'projection-fallback', points: new Float32Array(rim.points), openingDirection, centroid, tangent, bitangent, visibilityMask: new Uint8Array(rim.visibilityMask), visibilityResolution: rim.visibilityResolution, visibilityMin, visibilityMax },
    stamps: policy.stamps.map(cloneDentalStamp),
  };
  if (policy.kind === 'two-contour') {
    const { region } = policy;
    // Older projects may list provisional gap alternates; the policy now offers its repair
    // alternates itself (recomputed on use, never saved), so the list is checked and dropped.
    const gapAlternateIds = (policy as { gapAlternateIds?: unknown }).gapAlternateIds;
    const structure = policy.structure;
    if (structure !== undefined && (typeof structure !== 'object' || structure === null ||
      typeof structure.treeEnabled !== 'boolean' || typeof structure.bracesEnabled !== 'boolean')) {
      throw new TypeError('dental structure must specify tree and braces as booleans');
    }
    if (gapAlternateIds !== undefined && (!Array.isArray(gapAlternateIds) || gapAlternateIds.length > 256 ||
      gapAlternateIds.some((id) => typeof id !== 'string' || !/^auto--?\d+_-?\d+_-?\d+$/.test(id)) ||
      new Set(gapAlternateIds).size !== gapAlternateIds.length)) {
      throw new TypeError('dental alternate IDs must be unique automatic contact IDs');
    }
    if (region.kind !== 'proposal' || !(region.allowedFaces instanceof Uint8Array) || region.allowedFaces.length !== mesh.indices.length / 3 ||
      !(region.outerEdges instanceof Uint32Array) || !(region.outerRidgeEdges instanceof Uint32Array) ||
      !(region.outerConnectorEdges instanceof Uint32Array) || !(region.openingEdges instanceof Uint32Array) ||
      // An open arch has NO inner opening (the engine returns an empty opening contour, dental/region.rs), so an empty
      // opening is valid; a non-empty one is still a loop of at least three edges. Requiring >= 6 here crashed the app
      // after Step 1 on every open-arch aligner (2026-11-27, found by walking real samples through section l).
      region.outerEdges.length < 6 || (region.openingEdges.length !== 0 && region.openingEdges.length < 6) ||
      region.outerEdges.length % 2 !== 0 || region.openingEdges.length % 2 !== 0) {
      throw new TypeError('dental region does not match the mesh');
    }
    for (const value of region.allowedFaces) if (value !== 0 && value !== 1) throw new TypeError('dental region mask must be binary');
    const { contactFaces, contacts } = region;
    if (contactFaces !== undefined || contacts !== undefined) {
      if (!(contactFaces instanceof Uint8Array) || contactFaces.length !== mesh.indices.length / 3 || !Array.isArray(contacts)) {
        throw new TypeError('dental contact footprint does not match the mesh');
      }
      for (const value of contactFaces) if (value !== 0 && value !== 1) throw new TypeError('dental contact mask must be binary');
      for (const contact of contacts) {
        if (contact.rim !== undefined && contact.rim !== 'outer' && contact.rim !== 'opening') {
          throw new TypeError('dental contact rim must be outer or opening');
        }
        if (!Number.isInteger(contact.face) || contactFaces[contact.face] !== 1 ||
          !Number.isFinite(contact.distanceAlongContour) || contact.distanceAlongContour < 0 ||
          !Number.isFinite(contact.distanceFromContour) || contact.distanceFromContour < 0) {
          throw new TypeError('dental contact lies outside its footprint');
        }
        normalizeVector(contact.position, 'dental contact position');
        normalizeVector(contact.normal, 'dental contact normal');
      }
    }
    for (const value of [...region.outerEdges, ...region.outerRidgeEdges, ...region.outerConnectorEdges, ...region.openingEdges]) if (value >= mesh.positions.length / 3) throw new TypeError('dental region edge is outside the mesh');
    return { ...base, kind: 'two-contour',
      // Saved without a tuning: the defaults of the time, so the saved strip still reproduces.
      tuning: policy.tuning ? parseDentalTuning(policy.tuning, profileId) : { ...UNSAVED_TUNING },
      ...(structure ? { structure: { treeEnabled: structure.treeEnabled, bracesEnabled: structure.bracesEnabled } } : {}), region: {
      kind: 'proposal', allowedFaces: new Uint8Array(region.allowedFaces), outerEdges: new Uint32Array(region.outerEdges),
      outerRidgeEdges: new Uint32Array(region.outerRidgeEdges), outerConnectorEdges: new Uint32Array(region.outerConnectorEdges),
      openingEdges: new Uint32Array(region.openingEdges),
      ...(contactFaces && contacts ? { contactFaces: new Uint8Array(contactFaces),
        contacts: contacts.map((contact) => ({ face: contact.face,
          ...(contact.rim ? { rim: contact.rim } : {}),
          position: normalizeVector(contact.position, 'dental contact position'),
          normal: normalizeVector(contact.normal, 'dental contact normal'),
          distanceAlongContour: contact.distanceAlongContour, distanceFromContour: contact.distanceFromContour })) } : {}),
      diagnostics: {
        regionFaces: [...region.diagnostics.regionFaces], connectorLengths: [...region.diagnostics.connectorLengths],
      },
    } };
  }
  if (policy.kind !== undefined && policy.kind !== 'legacy') throw new TypeError('unknown dental policy kind');
  if (policy.origin !== undefined && policy.origin !== 'manual-area') throw new TypeError('unknown dental policy origin');
  return policy.kind === 'legacy' ? { ...base, kind: 'legacy', ...(policy.origin ? { origin: policy.origin } : {}) } : base;
}

/**
 * A drawn rim copied out of the caller's hands, every number checked. The scene never shares a mutable
 * array with whoever dispatched the command, the same rule the stamps follow.
 */
function cloneSurfacePath(path: SurfacePath): SurfacePath {
  if (typeof path !== 'object' || path === null || !Array.isArray(path.anchors)) throw new TypeError('a drawn rim must have a list of anchors');
  if (typeof path.closed !== 'boolean') throw new TypeError('a drawn rim must say whether it is closed');
  const anchors = path.anchors.map((anchor): SurfaceAnchor => ({
    position: normalizeVector(anchor.position, 'rim anchor position'),
    normal: normalizeVector(anchor.normal, 'rim anchor normal'),
  }));
  if (path.closed && anchors.length < 3) throw new TypeError('a closed rim needs three anchors');
  return { anchors, closed: path.closed };
}

function cloneDentalStamp(stamp: DentalAllowStamp): DentalAllowStamp {
  if (stamp.kind !== 'allow' && stamp.kind !== 'erase' || !Number.isFinite(stamp.radius) || stamp.radius <= 0) throw new TypeError('dental stamp must have a positive radius and known kind');
  return { center: normalizeVector(stamp.center, 'dental stamp center'), radius: stamp.radius, normal: normalizeVector(stamp.normal, 'dental stamp normal'), kind: stamp.kind };
}

function normalizePair(vector: readonly number[], label: string): [number, number] {
  if (vector.length !== 2 || vector.some((value) => !Number.isFinite(value))) throw new TypeError(`${label} must contain two finite numbers`);
  return [vector[0]!, vector[1]!];
}

/** Either shape: `b64` as written since the string-limit fix, `values` as every older file holds. */
function isTypedArrayEncoding(value: unknown): value is { $printSceneType: 'Float32Array' | 'Uint32Array' | 'Uint8Array'; values?: number[]; b64?: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const encoded = value as Record<string, unknown>;
  if (encoded.$printSceneType !== 'Float32Array' && encoded.$printSceneType !== 'Uint32Array' && encoded.$printSceneType !== 'Uint8Array') return false;
  // EITHER SHAPE, and the checks stay as strict as they were: `b64` as written since the
  // string-limit fix, `values` as every older file holds. Nothing else is a typed array - a file
  // claiming the type with neither payload must fall through and be refused by `normalizeScene`,
  // not revived as an empty array that passes validation and prints nothing.
  if (typeof encoded.b64 === 'string') return true;
  return Array.isArray(encoded.values) && encoded.values.every((entry) => typeof entry === 'number');
}

function normalizeJsonObject(value: JSONObject): JSONObject {
  const normalized = cloneJsonValue(value);
  if (Array.isArray(normalized) || normalized === null || typeof normalized !== 'object') {
    throw new TypeError('Expected a JSON-safe object');
  }
  return normalized;
}

function cloneJsonValue(value: unknown, ancestors = new WeakSet<object>()): JSONValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    throw new TypeError('Expected a JSON-safe finite number');
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError('Expected a JSON-safe non-cyclic value');
    ancestors.add(value);
    const result = value.map((entry) => cloneJsonValue(entry, ancestors));
    ancestors.delete(value);
    return result;
  }
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Expected a JSON-safe plain object');
    if (ancestors.has(value)) throw new TypeError('Expected a JSON-safe non-cyclic value');
    ancestors.add(value);
    const result: JSONObject = {};
    for (const [key, entry] of Object.entries(value)) result[key] = cloneJsonValue(entry, ancestors);
    ancestors.delete(value);
    return result;
  }
  throw new TypeError('Expected a JSON-safe value');
}
