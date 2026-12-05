# Support edits (`src/supports`)

## Overview

What an operator's edit to supports MEANS, kept free of any renderer so both viewports (three.js and Babylon) share one
decision. Since 2026-12-05 the rules themselves live in geocore `editing/` (batch A of
`mixo-geocore/docs/plans/2026-12-05-support-editing-shared.md`), shared with mixomesh: `tipDrag.ts` (tip-drag rules),
`editIntents.ts` (removal and move sequences as neutral intents), `addOutcome.ts` (the fate of a hand-added support once
its build lands; `App.tsx` imports it directly). This folder keeps the mapping of those intents to this app's commands
(`selection.ts`, `tipMove.ts`), the pointer's effect on supports as one hook (`useSupportEdits.ts`), and a runtime-only
record of contacts the overlap rule dropped (`buriedCache.ts`), and which hand edits still wait for a build (`heldEdits.ts`). Most files in the folder are tests of rules
whose code lives elsewhere (`rustSupports`, `safetyParity`, `exportBytes`, `export`, `liftPlate`, `jobRunner*`,
`knotIslands`, `landing`, `zones`, `unitSupports` test the vendored host). Legacy input read (not modified):
[`README.md`](./README.md) (same folder in the repo). Child: [`./unresolved/EGM.md`](./unresolved/EGM.md).

## Interface

- Re-exported from geocore `editing/tipDrag.ts` by `tipMove.ts:15`: `movePress(press: TipPress): boolean` (`tipDrag.ts:60`), true for a left press on the nearest contact support of the ACTIVE object under Select + Click, `TipPress` fields `hit, button, tool, selectStyle, active, contact, nearest` (`:24`); `moveRelease({ travel, onModel, cancelled }): 'move'|'click'|'cancel'` (`:81`), travel at or under `CLICK_TOLERANCE` is a click, tested before `cancelled`; `TipTarget` (unit-local, `:102`) and `TipDrop = TipTarget` (world; same shape by alias, `:122`).
- `moveCommands(unit, pointId, to: TipTarget, createId)` -> `{ commands, selectId }` (`tipMove.ts:22`): geocore `tipMoveIntents` (`tipDrag.ts:142`) mapped by `intentCommands`.
- `intentCommands(unitId, intents: EditIntent[])` -> `SceneCommand[]` (`selection.ts:17`): one command per intent, same order (`removeManual` -> `manual/remove`, `markDeleted` -> `deletion/add`, `moveManual` -> `manual/move`, `addManual` -> `manual/add`, `setSettings` -> `contactSettings/set`).
- `deleteCommands(unit, ids)` -> `SceneCommand[]` (`selection.ts:32`): geocore `removalIntents` (`editIntents.ts:24`) mapped; manual ids -> `manual/remove`; the rest -> one `deletion/add`.
- `useSupportEdits(deps: SupportEditDeps)` -> `{ onAddContact, onRemoveContact, onEditMiss, onPickTip, onErase, onToggleContact, onMoveTip, onMoveTipCancelled }` (`useSupportEdits.ts:52,191`). `addTip` is intentionally not returned (`:189-190`).
- Not here any more: `addOutcome(added, scene, build, failed?)`, `notBuiltByHand`, `leftOutSentence` are geocore `editing/addOutcome.ts:34,47,59`, imported by `App.tsx:100`.
- `heldOutcome(edit: HeldEdit, view)` -> `AddOutcome` (`heldEdits.ts:47`) and `settleHeldEdits(held, viewOf)` -> `{ waiting, settled, line?, leftOutUnits }` (`heldEdits.ts`; `leftOutUnits` = the units with a left-out edit, which App checks when no check has run on them yet, so "the spot is marked" is true - UX sweep A4): geocore `addOutcome` per held edit, with the manual ids counted only AT the edit's position; a left-out edit wins the line, else the newest made one ('Support added.' / 'Support moved.'); a gone or failed edit says nothing.
- `rememberBuried(unitId, positions)`, `buriedOf(unitId)`, `forgetBuried(unitId?)` (`buriedCache.ts:19,24,29`).

## Invariants

- Both viewports adapt the rules re-exported by `tipMove.ts`; no viewport adapter, and no mapper in this folder, may add an `if` about what the gesture means: that is a rule mixomesh would not get (`selection.ts:5-10`). `movePress` no longer requires the tip to be selected (round 42) - do not restore it (`tipDrag.ts`, comment above `movePress`).
- A manual tip moves in place keeping its id and its `contactSettings`; an automatic tip becomes `deletion/add` + `manual/add` with settings re-applied under the new id, read before the removal (`tipMoveIntents`, `tipDrag.ts:142`), and the caller renames the selection (`useSupportEdits.ts:164-166`).
- Off the model, or a lost pointer after real travel, cancels a move (`moveRelease`, `tipDrag.ts:81`); the last valid point on a silhouette is never used.
- World -> unit-local conversion happens in the hook, at each entry point, and the two frames are told apart by type NAME only (`TipTarget` vs `TipDrop`) - structurally identical (`tipDrag.ts:102,122`).
- `onAddContact` / `onRemoveContact` / `onErase` / `onMoveTip` do nothing in session mode `zones` (`useSupportEdits.ts:78,116,137,155`); `onPickTip`/`onToggleContact` act only when `selectsTips(session)` and the unit is the active one (`:129,182`).
- Step 2's Add (`dental` stage `area`) goes through `addTip` and snaps to a suggested tip within Click reach, hiding that candidate in the same batch (`useSupportEdits.ts:81,60-75`).
- A hand-added support's ring stays open until the build that holds it lands: `addOutcome` is `waiting` until `build.manualIds` contains the id (geocore `editing/addOutcome.ts:34`); a failed build closes it (`failed` argument).
- A MOVED tip is held the same way (`kind: 'move'`), but matched by id AND exact position: a moved manual tip keeps its id, so an old build already "has" it (cia MD-07). No tolerance in the compare: the build echoes the position it was given (`heldEdits.ts` header). Each edit is held on its own, so a second Add never replaces the first one's answer (MD-08).
- `buriedCache` is runtime-only, never saved, stored in the UNIT frame (`buriedCache.ts:3-14`); `forgetBuried` is called when checks reset a unit.

## Side Effects

- `useSupportEdits` dispatches scene commands (`batch` of `manual/add`, `deletion/add`, `manual/move`, `supports/set`, `contactSettings/set`, `manual/remove`), sends session events (`toggleContact`, `restoreSelection`), sets status lines and the "added" marker via injected callbacks (`:73,92,98,104,163-168`). It generates ids with `crypto.randomUUID()` (`:71,83,162`).
- `tipMove.ts`, `selection.ts`, `heldEdits.ts`: pure.
- `buriedCache.ts`: module-level `Map` keyed by unit id (`:16`), shared across the app and cleared per unit.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/{addTip,removal,session,status,pick,types,tipDrag,editIntents}` (shared snapping, nearest-contact, `selectsTips`, `CLICK_TOLERANCE`); `@mixo-geocore/host/{dental/alignerProfiles,state/transform,supports/unitSupports,core/*}`; `../state/project` (`PrintScene`, `PrintUnit`, `SceneCommand`); `../components/useDentalPreview` (type `DentalTipPreview`); `../i18n` (`Message`).
- Used by: `src/App.tsx` (`useSupportEdits`, `selection`), `src/components/viewport/UnitObject.tsx` and `viewport/babylon/tipMove.ts` (`tipMove`), `src/components/useRegenerate.ts` (`rememberBuried`), `src/components/useSupportChecks.ts` (`buriedOf`, `forgetBuried`).
- Shared state / events: scene commands above; session events `toggleContact`, `restoreSelection`; session `mode`, `dentalStage`, `selection`; live refs `session`, `scene`, `area` handed in by `App.tsx`.
- Related contracts: [`../dental/EGM.md`](../dental/EGM.md) (Step 2/3 stage rules); `./unresolved/EGM.md`.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| README: world -> local conversion "in exactly one place" | DIVERGES (it happens at five sites: `addTip`, `onAddContact`, `onPickTip`, `onMoveTip` x2) | `useSupportEdits.ts:63,85-86,130,160-161,167` |
| Any support under the press can start a move (not only selected) | IMPLEMENTED | geocore `tipDrag.ts:60` |
| Two renderers behave identically because they share this module | INTENDED; not machine-checked beyond `tipMove.test.ts` | geocore `tipDrag.ts` header; adapter at `viewport/babylon/tipMove.ts` |
| mixoDental and mixomesh edit supports the same way because both import geocore `editing/` | INTENDED (owner 2026-12-05, "same and shared"); mixomesh adopts batch A after this app's gate | the plan's Approval table |
| The mapping keeps the commands the old in-app rules made | IMPLEMENTED; `tipMove.test.ts` and `selection.test.ts` pass unedited | `selection.ts:17` |
| Moved automatic tip carries its custom settings | IMPLEMENTED | geocore `tipDrag.ts:142` |
| A click that never travelled is a click even when cancelled | IMPLEMENTED | geocore `tipDrag.ts:81` |
| A removal is exact (id), Click reach only picks which support a click hits | IMPLEMENTED | `useSupportEdits.ts:102-113` |
| `buriedCache` needs no persistence | ASSUMED (derived from the placement, re-created on the next placement) | `buriedCache.ts:3-14` |
| README "Twenty files, fifteen are tests" | IMPLEMENTED (20 code and test files, 2026-12-05, after `heldEdits`) | folder listing |
| `leftOutSentence` handles every engine reason code | ASSUMED (default branch answers "no safe way down") | geocore `editing/addOutcome.ts:59` |

## Open Questions

- `useSupportEdits` mixes two features (Step 2 Add snapping and the generic editor's add/remove/pick/move); `addTip` is only reachable through `onAddContact`'s stage test - would a second caller (denture Step 2) need a different entry?
- The `area` ref holds `inArea` (unused by this file) and `dentalPreview`; is `inArea` still read anywhere?
- `onRemoveContact` and `onErase` list `scene` in deps but read it through `unitOf`; harmless but suggests deps drifted.

## Verification

- Run: `npx vitest run src/supports` (includes parity and export tests that read `samples/` and the wasm engine; some skip without them).
