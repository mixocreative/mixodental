# Plate and support-build views (`src/plate`)

## Overview
TWO LIVE JOBS AND TWO DORMANT ONES. Live: the pure questions the shell asks of the support-build map (`buildViews.ts`) and the
`HeldBuild`/`hasGeometry`/`builtGeometry` types (`releasedBuild.ts`). DORMANT (no production caller, still tested): the printer config reader
(`printerProfiles.ts`) and the plate-packing adapter (`plateLayout.ts`), because the owner RETIRED the build plate (`src/components/PlatePanel.tsx:3-11`,
`src/components/usePlateArrange.ts:5-25`: objects are laid out with the plate-less `arrangeCommands`; "the seam is kept, unwired and still tested").
The folder's original purpose: which printer's plate to pack, how to feed the engine's
plate packer and read its answer, what a finished unit's support build would KEEP when its geometry is freed (memory; the release is built and tested but currently NOT triggered), and the pure questions
the shell asks of the build map. The packing algorithm and the build type are the engine's (`vendor/mixo-geocore/editing/arrange.ts`,
`host/supports/plateArrange.ts`, `host/supports/unitSupports.ts`); the build MAP itself (`built`, `failedBuilds`) deliberately stays in `src/App.tsx` (a hub, not a
job: `buildViews.ts:13-16`). No legacy `README.md` in this folder.

## Interface
- `printerProfiles.ts`: `PrinterProfile {id, name, process:'resin', plate: PlateSize}`, `PrinterProfiles {defaultId, printers}`, `parsePrinterProfiles(raw)` (`:30`, throws `TypeError` naming the bad row), `PRINTERS` (parsed at import time from `../config/printers.json`, `:48`), `printerById(id, profiles)` (falls back to the default, `:51`), `loadPrinter(storage?)`, `savePrinter(id, storage?)` (key `mixodental.printer`, `:55`), `plateSizeText`.
- `plateLayout.ts`: `plateFootprints(units, built)` (`:28`), `footprintKey`, `footprintKeys(units, footprints)`, `editedCases(before, now)`, `PlateArrangement {command?, moved, unplaced, conflicts}`, `arrangePlateCases(units, footprints, plate, edited?)` (`:71`).
- `releasedBuild.ts`: `KeptBuild` = `Pick<GeneratedSupportMesh, 'dropped'|'droppedByZones'|'footprint'|'leftOut'>`, `HeldBuild = GeneratedSupportMesh | KeptBuild`, `hasGeometry(mesh)` (`:47`, keyed on `'positions' in mesh`), `releaseBuild(build)` (`:59`), `releaseFinished(built, finished, keep)` (`:77`), `builtGeometry(unit, entry)` (`:111`), `buildBytes(mesh)`.
- `buildViews.ts`: `RimGap`, `isSettled`, `isBuilding`, `withGeometry`, `meshesOf`, `rimGap(unit, entry)` (`:84`).

## Invariants
- `PRINTERS` is validated on module load: version 1, at least one printer, unique non-empty ids, resin only, positive plate dims, `default` names a listed printer. A broken config throws at import: "a broken config is a bug, not a fallback" (`printerProfiles.ts:29-45`). `printerById` of an unknown/missing saved id returns the default.
- Printer choice is per-user localStorage; every access is in try/catch (blocked storage lasts this visit) (`:58-71`).
- Footprints are used only when the unit's latest build still describes it: same `supports` object AND same rotation (a move shifts the plate position, which the outline is relative to) (`plateLayout.ts:33`). Otherwise the engine packs by `boxFootprint`.
- `footprintKey` rounds to 0.1 mm so float noise between two builds is not an "edit" (`plateLayout.ts:40-42`).
- `arrangePlateCases`: `edited` undefined = one full pack; otherwise one incremental run per edited id with all others frozen; many `transform/set` moves collapse to the LAST per unit and one `batch` command (one undo step) or none (`:73-93`).
- `releaseBuild` is idempotent (returns the same object when already released) so a map update is reference-equal and React skips re-render; `footprint`, `droppedByZones`, `leftOut` are copied only when present, so key presence is never misleading (`releasedBuild.ts:55-71`).
- `releaseFinished` never releases a unit named in `keep` (a LIST: the active unit AND the selection) and returns the same map object when nothing changed (`:77-96`).
- `builtGeometry` is the single reader of "current build WITH geometry": a released build narrows to `undefined`, and check + staleness test must both use it or a released unit looks permanently stale and re-checks every 600 ms (`releasedBuild.ts:98-117`).
- `isSettled`/`isBuilding` compare unit IDENTITY, not id, so an edited unit (same id, new object) reads as unsettled; a unit with `supports === undefined` is never "building" (`buildViews.ts:32-48`).
- `rimGap` returns `undefined` for "no verdict" AND "rim fine", but `'unavailable'` when the coverage was never computed (released/old build) (`buildViews.ts:84-93`).

## Side Effects
- `loadPrinter`/`savePrinter` read/write `localStorage['mixodental.printer']`; `PRINTERS` parsing runs at module import. Everything else is pure (returns new maps/commands; inputs not mutated).
- Releasing a build would drop the references to its `positions`/`indices` (the memory win is realised only when no other reference holds them, e.g. the `problems` entry). In the running app nothing calls `releaseFinished` today (see the table).

## Cross-Module Interactions
- Depends on: `../state/project` (`PrintUnit`, `SceneCommand`), `../config/printers.json` (see [`../config/EGM.md`](../config/EGM.md)); ENGINE: `@mixo-geocore/editing/arrange` (`arrangeOnPlate`, `boxFootprint`, `PlateFootprint`, `PlateSize`), `@mixo-geocore/host/core/supports/mesh` (`GeneratedSupportMesh`), `@mixo-geocore/host/supports/unitSupports` (`currentBuild`, `UnitBuild`, `BuiltSupports`).
- Used by: LIVE: `src/App.tsx:138,140` (`hasGeometry`, `isBuilding`, `meshesOf`, `rimGap`, `withGeometry`), `src/components/{useSupportBuilds,useSupportChecks,useFixSpot}.ts` (`HeldBuild`, `builtGeometry`). NOT USED in production: `plateLayout.ts`, `printerProfiles.ts` (grep of `src` finds importers only in `*.test.ts`; `PlatePanel.tsx`/`usePlateArrange.ts` mention them in comments only; `viewport/PlateOutline.tsx` takes a `PlateSize` prop and `ObjectViewport.tsx:128` renders it only when a `plate` prop is passed). `src/recipes/recipeBook.ts` cites `printerProfiles` only as the storage pattern it copied.
- Shared state / events: `built` and `failedBuilds` maps live in `App.tsx` (read through `buildViews.ts`); `arrangePlateCases` would produce a batched `transform/set` but is dormant; localStorage key `mixodental.printer` is only touched by the dormant `loadPrinter`/`savePrinter`. Engine-boundary trap: `arrangeOnPlate` returns geocore's reduced `SceneCommand`; `plateLayout.ts:81` casts it to the app's wider union.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A finished unit's support geometry is freed, only outline/dropped/leftOut kept, so a deck of N rows is affordable | DIVERGES (header says it is what makes the deck affordable; the trigger is OFF) | `releaseFinished` has NO production caller: `releaseTrigger.test.ts:4-45` is a tripwire that fails the moment one appears; it was switched off after finished supports vanished from the plate (`App.tsx:399` comment). Only `hasGeometry`, `builtGeometry`, `releaseBuild` (tests) are live |
| Turning the release on later needs two things in the same change: free the `problems` entry's full mesh, and make a released unit rebuildable (clear `useSupportBuilds`'s `requested`) | INTENDED | `releaseTrigger.test.ts:13-25` |
| Plan said widening `UnitBuild` was needed | DIVERGES (plan wrong) | `releasedBuild.ts:19-30`: `UnitBuild<T extends BuiltSupports>` was already generic |
| Only `footprint` of a build is read by the layout code | IMPLEMENTED | `plateLayout.ts:20` types `Pick<GeneratedSupportMesh,'footprint'>` |
| The packer packs in the plate frame centred on the origin (width along x, depth along z) | INTENDED | `printerProfiles.ts:5-9`; implemented inside geocore `arrangePlate`, not read |
| `arrangeOnPlate` `edited` option is a single id per run | IMPLEMENTED | `plateLayout.ts:73` maps each edited id to its own run; engine signature `edited?: string` (`editing/arrange.ts:101`) |
| The app packs objects inside the chosen printer's build plate (the module headers' premise) | DIVERGES | owner retired the build plate: `PlatePanel.tsx:3-11`, `usePlateArrange.ts:5-25`; the live arrange is `arrangeCommands(units, ids)` (`usePlateArrange.ts:35`), which takes no plate size |
| `plateLayout.ts`, `printerProfiles.ts` and `config/printers.json` are kept as a revivable seam, still tested | INTENDED | `usePlateArrange.ts:21-25`; tests `plateLayout.test.ts`, `printerProfiles.test.ts`; no production import (grep) |
| Printer names are never translated (product names) | INTENDED | `printerProfiles.ts:14` |
| Plate sizes in `printers.json` match the printers' real build areas | ASSUMED | values hard-coded in config; nothing checks them |

## Open Questions
- `PlateArrangement.conflicts` and `unplaced` come from geocore; their semantics are documented only in the engine. Does the UI treat `conflicts` as blocking?
- `rimGap` returns `'unavailable'` for any non-`two-contour`-with-no-coverage case but `undefined` when `entry.unit !== unit`; a stale build during a rebuild therefore shows NO note rather than "could not measure". Intended?
- `buildBytes` has no production consumer (only `releasedBuild.test.ts`); the "memory note" its doc names is not wired, or lives elsewhere.

## Verification
- Run: `npx vitest run src/plate`
