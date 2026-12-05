# Support edits (`src/supports`)

## Overview

What an operator's edit to supports MEANS, kept free of any renderer so both viewports (three.js and Babylon) share one
decision: tip-drag rules (`tipMove.ts`), turning a selection into scene commands (`selection.ts`), the pointer's effect on
supports as one hook (`useSupportEdits.ts`), the fate of a hand-added support once its build lands (`addOutcome.ts`), and a
runtime-only record of contacts the overlap rule dropped (`buriedCache.ts`). Most files in the folder are tests of rules
whose code lives elsewhere (`rustSupports`, `safetyParity`, `exportBytes`, `export`, `liftPlate`, `jobRunner*`,
`knotIslands`, `landing`, `zones`, `unitSupports` test the vendored host). Legacy input read (not modified):
[`README.md`](./README.md) (same folder in the repo). Child: [`./unresolved/EGM.md`](./unresolved/EGM.md).

## Interface

- `movePress(press: TipPress): boolean` (`tipMove.ts:61`): true for a left press on the nearest contact support of the ACTIVE object under Select + Click. `TipPress` fields: `hit, button, tool, selectStyle, active, contact, nearest` (`:25-45`).
- `moveRelease({ travel, onModel, cancelled }): 'move'|'click'|'cancel'` (`tipMove.ts:82`); travel at or under `CLICK_TOLERANCE` is a click, tested before `cancelled`.
- `moveCommands(unit, pointId, to: TipTarget, createId)` -> `{ commands, selectId }` (`tipMove.ts:142`); `TipTarget` (unit-local) and `TipDrop = TipTarget` (world; same shape by alias, `:103,123`).
- `deleteCommands(unit, ids)` -> `SceneCommand[]` (`selection.ts:6`): manual ids -> `manual/remove`; the rest -> one `deletion/add`.
- `useSupportEdits(deps: SupportEditDeps)` -> `{ onAddContact, onRemoveContact, onEditMiss, onPickTip, onErase, onToggleContact, onMoveTip, onMoveTipCancelled }` (`useSupportEdits.ts:52,191`). `addTip` is intentionally not returned (`:189-190`).
- `addOutcome(added, scene, build, failed?)` -> `{kind: 'waiting'|'gone'|'built'|'left-out'|'failed'}` (`addOutcome.ts:32`); `notBuiltByHand(manualIds, leftOut)` (`:45`); `leftOutSentence(reason)` (`:57`).
- `rememberBuried(unitId, positions)`, `buriedOf(unitId)`, `forgetBuried(unitId?)` (`buriedCache.ts:19,24,29`).

## Invariants

- Both viewports adapt `tipMove.ts`; no viewport adapter may add an `if` about what the gesture means (`tipMove.ts:18-22`). `movePress` no longer requires the tip to be selected (round 42) - do not restore it (`:50-57`).
- A manual tip moves in place keeping its id and its `contactSettings`; an automatic tip becomes `manual/add` + `deletion/add` with settings re-applied under the new id (`moveCommands`, `tipMove.ts:148-162`), and the caller renames the selection (`useSupportEdits.ts:164-166`).
- Off the model, or a lost pointer after real travel, cancels a move (`moveRelease`, `tipMove.ts:90-92`); the last valid point on a silhouette is never used.
- World -> unit-local conversion happens in the hook, at each entry point, and the two frames are told apart by type NAME only (`TipTarget` vs `TipDrop`) - structurally identical (`tipMove.ts:96-107`).
- `onAddContact` / `onRemoveContact` / `onErase` / `onMoveTip` do nothing in session mode `zones` (`useSupportEdits.ts:78,116,137,155`); `onPickTip`/`onToggleContact` act only when `selectsTips(session)` and the unit is the active one (`:129,182`).
- Step 2's Add (`dental` stage `area`) goes through `addTip` and snaps to a suggested tip within Click reach, hiding that candidate in the same batch (`useSupportEdits.ts:81,60-75`).
- A hand-added support's ring stays open until the build that holds it lands: `addOutcome` is `waiting` until `build.manualIds` contains the id (`addOutcome.ts:34-36`); a failed build closes it (`failed` argument).
- `buriedCache` is runtime-only, never saved, stored in the UNIT frame (`buriedCache.ts:3-14`); `forgetBuried` is called when checks reset a unit.

## Side Effects

- `useSupportEdits` dispatches scene commands (`batch` of `manual/add`, `deletion/add`, `manual/move`, `supports/set`, `contactSettings/set`, `manual/remove`), sends session events (`toggleContact`, `restoreSelection`), sets status lines and the "added" marker via injected callbacks (`:73,92,98,104,163-168`). It generates ids with `crypto.randomUUID()` (`:71,83,162`).
- `addOutcome.ts`, `tipMove.ts`, `selection.ts`: pure.
- `buriedCache.ts`: module-level `Map` keyed by unit id (`:16`), shared across the app and cleared per unit.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/{addTip,removal,session,status,pick,types}` (shared snapping, nearest-contact, `selectsTips`, `CLICK_TOLERANCE`); `@mixo-geocore/host/{dental/alignerProfiles,state/transform,supports/unitSupports,core/*}`; `../state/project` (`PrintScene`, `PrintUnit`, `SceneCommand`); `../components/useDentalPreview` (type `DentalTipPreview`); `../i18n` (`Message`).
- Used by: `src/App.tsx` (`useSupportEdits`, `addOutcome`, `selection`), `src/components/viewport/UnitObject.tsx` and `viewport/babylon/tipMove.ts` (`tipMove`), `src/components/useRegenerate.ts` (`rememberBuried`), `src/components/useSupportChecks.ts` (`buriedOf`, `forgetBuried`).
- Shared state / events: scene commands above; session events `toggleContact`, `restoreSelection`; session `mode`, `dentalStage`, `selection`; live refs `session`, `scene`, `area` handed in by `App.tsx`.
- Related contracts: [`../dental/EGM.md`](../dental/EGM.md) (Step 2/3 stage rules); `./unresolved/EGM.md`.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| README: world -> local conversion "in exactly one place" | DIVERGES (it happens at five sites: `addTip`, `onAddContact`, `onPickTip`, `onMoveTip` x2) | `useSupportEdits.ts:63,85-86,130,160-161,167` |
| Any support under the press can start a move (not only selected) | IMPLEMENTED | `tipMove.ts:61-64` |
| Two renderers behave identically because they share this module | INTENDED; not machine-checked beyond `tipMove.test.ts` | `tipMove.ts:9-22`; adapter at `viewport/babylon/tipMove.ts` |
| Moved automatic tip carries its custom settings | IMPLEMENTED | `tipMove.ts:151-160` |
| A click that never travelled is a click even when cancelled | IMPLEMENTED | `tipMove.ts:90-91` |
| A removal is exact (id), Click reach only picks which support a click hits | IMPLEMENTED | `useSupportEdits.ts:102-113` |
| `buriedCache` needs no persistence | ASSUMED (derived from the placement, re-created on the next placement) | `buriedCache.ts:3-14` |
| README "Eighteen files, fourteen are tests" | DIVERGES (21 files here plus `unresolved/` (2 files); the count drifted) | folder listing |
| `leftOutSentence` handles every engine reason code | ASSUMED (default branch answers "no safe way down") | `addOutcome.ts:57-73` |

## Open Questions

- `useSupportEdits` mixes two features (Step 2 Add snapping and the generic editor's add/remove/pick/move); `addTip` is only reachable through `onAddContact`'s stage test - would a second caller (denture Step 2) need a different entry?
- The `area` ref holds `inArea` (unused by this file) and `dentalPreview`; is `inArea` still read anywhere?
- `onRemoveContact` and `onErase` list `scene` in deps but read it through `unitOf`; harmless but suggests deps drifted.

## Verification

- Run: `npx vitest run src/supports` (includes parity and export tests that read `samples/` and the wasm engine; some skip without them).
