# Denture parts (`src/denture/parts`)

## Overview
How a multi-part dental file is shown. The engine splits the file and gives each part a role (target, fused, add-on, debris, unknown); nothing is decided here, the module orders the list, counts roles, builds a face mask for the viewport tint and renders the parts list. Used by denture Step 2 and (via `kind`) the aligner.

## Interface
- `ROLE_LABEL`, `showsPartsList(parts)`, `orderedParts(parts)`, `roleCounts(parts)`, `addOnFaceMask(parts, faceCount)`, `placementParts(result)` (`partRoles.ts:14,20,23,28,35,44`).
- `PartsList({parts, kind='denture'})` renders `null` for a one-part file (`PartsList.tsx:12-13`).
- `AddOnTint {mask, colour}` and `dentureAddOnTint(mesh, built)` (`addOnTint.ts:13,28`), returns data, not a viewport node.

## Invariants
- The list shows only for more than one part (`partRoles.ts:20`).
- Sort order: role order target, fused, add-on, debris, unknown; larger volume first; then id (`partRoles.ts:17,24`); `unknown` sorts last on purpose (`:15-16`).
- `addOnFaceMask` is undefined when no add-on/fused part exists or `faceParts.length !== faceCount`, so a stale or mismatched face list never tints wrong faces (`partRoles.ts:37`).
- The mask is cached per `faceParts` array identity in a `WeakMap`, computed once per build (`addOnTint.ts:6,31`).
- The tint exists only for builds with at least two parts (`addOnTint.ts:30`).
- Debris rows say "no supports" regardless of tip count (`PartsList.tsx:26`).

## Side Effects
- `dentureAddOnTint` reads the CSS token `--part-addon` (`addOnTint.ts:33`) and writes the module-level WeakMap.
- `PartsList` calls `t()` / `plural()` (i18n) and renders `Panel` with `data-ui` names `${kind}-parts*`.

## Cross-Module Interactions
- Depends on: [engine](../engine/EGM.md) (`DentureParts`, `DentureMesh` types), `@mixo-geocore/host/dental/{dentureParts,placement}` types, `src/components/Panel`, `src/ui/tokenColour`, `src/i18n`.
- Used by: `App.tsx` (`PartsList`, `dentureAddOnTint`, `placementParts`/`partRoles`), [steps/supports](../steps/supports/EGM.md) (`DentureReviewPanel` renders `PartsList`).
- Shared state / events: none; viewport draws the mask with its own geometry (`FaceTintLayer` / `babylon/faceTint.ts`, per comment).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| `dentureAddOnTint` returns data so a second renderer can draw it | IMPLEMENTED | `addOnTint.ts:13-34` |
| Legacy README names `parts/addOnTint.tsx` | DIVERGES | file is `addOnTint.ts` (`src/denture/README.md` row for `parts/addOnTint.tsx`) |
| `addOnTint.ts` comment block is placed after the interface it describes (header order) | ASSUMED (cosmetic) | `addOnTint.ts:8-27` |
| An aligner also uses `PartsList` (kind `aligner`) and `placementParts` | IMPLEMENTED | `PartsList.tsx:12`, `partRoles.ts:44` |
| `faceParts` aligns to the unit's source triangle order | ASSUMED | length equality is the only check (`partRoles.ts:37`) |

## Open Questions
- The `WeakMap` is keyed by `faceParts` only; the same `faceParts` with a different `faceCount` would return the first cached mask.
- `placementParts` is a one-line pass-through here; does it belong with the aligner?

## Verification
- Run: `npx vitest run src/denture/parts`
