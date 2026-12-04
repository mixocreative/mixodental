/**
 * The scene model (PrintUnit, PrintScene, SceneCommand) and its one reducer, `reduceScene`.
 * Validation of untrusted values lives in `sceneNormalize.ts`; the project file's JSON encoding in
 * `projectEncoding.ts`. Split 2026-12-05: the reducer, the validators and the encoding were three jobs in one file.
 */
import type { PlacementResult, SupportPoint, TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { parseShapeOverride, type ShapeOverride } from '@mixo-geocore/host/core/supports/settings';
import type { ZoneStamp } from '@mixo-geocore/host/core/supports/zones';
import type { DentalAllowStamp, DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import type { ModelTransform } from '@mixo-geocore/host/state/transform';
import { normalizeDentureState, type DentureState } from '../denture/state/dentureState';
import { normalizeDrawnRim, type DentureDrawnRim } from '../denture/state/dentureRim';
import { normalizeFlip, type DentureFlip } from '../denture/state/caseFlip';
import type { SurfacePath } from '../core/surfacePath/path';
import type { ImportDiagnosis } from './diagnosis';
import { stamped, type Revisions } from './revisions';
import { reorients } from './rotation';
import { cloneDentalPolicy, cloneDentalStamp, cloneJsonValue, cloneSurfacePath, cloneTransform, normalizeContactSettings, normalizeJsonObject, normalizePlacement, normalizeSupportMesh, normalizeUnit } from './sceneNormalize';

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

function withoutActiveUnit(scene: PrintScene): PrintScene {
  const { activeUnitId: _activeUnitId, ...withoutActive } = scene;
  return withoutActive;
}
