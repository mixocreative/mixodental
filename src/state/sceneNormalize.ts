/**
 * Validates and clones scene data that came from outside the reducer's control: a saved project file, a history
 * snapshot, or a command's payload. One job: every value that leaves here is a fresh, checked copy, so a bad file is
 * REFUSED with a TypeError the operator can act on rather than opened half-empty.
 * TRAP: `project.ts` (the reducer) calls these for its command payloads, and this file takes its types back from
 * there - a type-only cycle, which is fine; never import a runtime value from `./project` here or module order breaks.
 */
import type { PlacementResult, Region, SupportPoint, TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { contactsHiddenByMarkers, rekeyPoints, remapDeleted } from '@mixo-geocore/host/supports/contactEdits';
import { defaultSupportSettings, parseShapeOverride } from '@mixo-geocore/host/core/supports/settings';
import { migrateOverhangAngle } from './overhangMigration';
import type { ZoneStamp } from '@mixo-geocore/host/core/supports/zones';
import type { DentalAllowStamp, DentalPolicy } from '@mixo-geocore/host/dental/dentalPolicy';
import { UNSAVED_TUNING, parseDentalTuning } from '@mixo-geocore/host/dental/tuning';
import { DEFAULT_PROFILE_ID, allAlignerProfiles, profileData } from '@mixo-geocore/host/dental/alignerProfiles';
import type { ModelTransform } from '@mixo-geocore/host/state/transform';
import { normalizeDentureState } from '../denture/state/dentureState';
import { normalizeDrawnRim } from '../denture/state/dentureRim';
import { normalizeFlip } from '../denture/state/caseFlip';
import type { SurfaceAnchor, SurfacePath } from '../core/surfacePath/path';
import type { ImportDiagnosis } from './diagnosis';
import { TOOL_ORDER } from './tools';
import type { Revisions } from './revisions';
import type { ContactSettings, JSONObject, JSONValue, PrintScene, PrintUnit, SupportMesh, SupportSettings } from './project';

/** Produces an independent, validated scene suitable for a history snapshot. */
export function normalizeScene(scene: PrintScene): PrintScene {
  return {
    units: scene.units.map((unit) => normalizeUnit(unit)),
    selectedUnitIds: scene.selectedUnitIds.map((id) => normalizeString(id, 'selected unit id')),
    ...(scene.activeUnitId === undefined ? {} : { activeUnitId: normalizeString(scene.activeUnitId, 'active unit id') }),
  };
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

export function normalizeUnit(unit: PrintUnit, copyMesh = true): PrintUnit {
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
export function normalizeContactSettings(value: unknown): ContactSettings {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: ContactSettings = {};
  for (const [id, entry] of Object.entries(value)) {
    const shape = parseShapeOverride(entry);
    if (Object.keys(shape).length > 0) out[id] = shape;
  }
  return out;
}

export function normalizeSupportMesh(mesh: SupportMesh): SupportMesh {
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

export function normalizePlacement(placement: PlacementResult): PlacementResult {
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

export function cloneTransform(transform: ModelTransform): ModelTransform {
  return {
    position: normalizeVector(transform.position, 'transform.position'),
    rotation: normalizeVector(transform.rotation, 'transform.rotation'),
  };
}

export function normalizeVector(vector: readonly number[], label: string): [number, number, number] {
  if (vector.length !== 3 || vector.some((value) => !Number.isFinite(value))) {
    throw new TypeError(`${label} must contain three finite numbers`);
  }
  return [vector[0], vector[1], vector[2]];
}

function normalizeString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new TypeError(`${label} must be a string`);
  return value;
}

export function cloneDentalPolicy(policy: DentalPolicy, mesh: TriangleMesh): DentalPolicy {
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
export function cloneSurfacePath(path: SurfacePath): SurfacePath {
  if (typeof path !== 'object' || path === null || !Array.isArray(path.anchors)) throw new TypeError('a drawn rim must have a list of anchors');
  if (typeof path.closed !== 'boolean') throw new TypeError('a drawn rim must say whether it is closed');
  const anchors = path.anchors.map((anchor): SurfaceAnchor => ({
    position: normalizeVector(anchor.position, 'rim anchor position'),
    normal: normalizeVector(anchor.normal, 'rim anchor normal'),
  }));
  if (path.closed && anchors.length < 3) throw new TypeError('a closed rim needs three anchors');
  return { anchors, closed: path.closed };
}

export function cloneDentalStamp(stamp: DentalAllowStamp): DentalAllowStamp {
  if (stamp.kind !== 'allow' && stamp.kind !== 'erase' || !Number.isFinite(stamp.radius) || stamp.radius <= 0) throw new TypeError('dental stamp must have a positive radius and known kind');
  return { center: normalizeVector(stamp.center, 'dental stamp center'), radius: stamp.radius, normal: normalizeVector(stamp.normal, 'dental stamp normal'), kind: stamp.kind };
}

function normalizePair(vector: readonly number[], label: string): [number, number] {
  if (vector.length !== 2 || vector.some((value) => !Number.isFinite(value))) throw new TypeError(`${label} must contain two finite numbers`);
  return [vector[0]!, vector[1]!];
}

export function normalizeJsonObject(value: JSONObject): JSONObject {
  const normalized = cloneJsonValue(value);
  if (Array.isArray(normalized) || normalized === null || typeof normalized !== 'object') {
    throw new TypeError('Expected a JSON-safe object');
  }
  return normalized;
}

export function cloneJsonValue(value: unknown, ancestors = new WeakSet<object>()): JSONValue {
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
