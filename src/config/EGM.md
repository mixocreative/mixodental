# App configuration data (`src/config`)

## Overview
Contains one data file, `printers.json`: the printers a plate packer could target. STATUS: DORMANT (kept as a revival seam, still tested; the app's
build plate is retired). There is no source code here; the file is parsed and validated by `../plate/printerProfiles.ts` at module load, and
nothing in production imports that module today. It is modelled on the sibling mixomesh `printers.json` (one row per printer, plate
in mm). No legacy `README.md`.

## Interface
- `printers.json` (`{ version: 1, default: <id>, printers: [{ id, name, process: "resin", plate: { widthMm, depthMm } }] }`). Current rows: `elegoo-saturn-4-ultra-16k` (default, 211.68 x 118.37), `elegoo-saturn-4-ultra` (218.88 x 122.88), `formlabs-form-4` (200 x 125), `formlabs-form-3b` (145 x 145). Adding a printer = adding a row; no code change.

## Invariants
- `version` must be exactly `1`; `printers` non-empty; every `id` and `name` a non-empty string; ids unique; `process` must be `"resin"`; `plate.widthMm` and `plate.depthMm` finite positive numbers; `default` must name a listed id. Any violation throws a `TypeError` naming the first bad row when `../plate/printerProfiles.ts` is imported (`printerProfiles.ts:30-45`), by design (no fallback). Because no production code imports that module now, a bad edit would currently fail only `printerProfiles.test.ts`, not the app.
- `widthMm` runs along x and `depthMm` along z, centred on the plate origin (`printerProfiles.ts:5-9`).

## Side Effects
- None (static JSON bundled by Vite via `import ... from '../config/printers.json'`, `printerProfiles.ts:1`).

## Cross-Module Interactions
- Depends on: nothing.
- Used by: `../plate/printerProfiles.ts` only (see [`../plate/EGM.md`](../plate/EGM.md)). That module currently has NO production importer: the owner retired the build plate, so the printer picker, `PlatePanel`'s plate section and the incremental re-pack were removed and this config is a kept, unwired seam (`src/components/PlatePanel.tsx:3-11`, `src/components/usePlateArrange.ts:21-25`).
- Shared state / events: the user's selection is stored in `localStorage['mixodental.printer']` (written by `savePrinter`), keyed by the `id` here; removing an id from this file makes a saved choice fall back to `default` (`printerById`, `printerProfiles.ts:51`).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| This file is "the one source of truth" for printers | IMPLEMENTED (but unused at runtime) | only importer is `printerProfiles.ts:1`, itself unimported by production code |
| A printer picker uses these rows | DIVERGES | the picker was retired with the build plate (`PlatePanel.tsx:3-11`); the "Layout" panel has one Arrange button |
| Schema is enforced | IMPLEMENTED | `parsePrinterProfiles` `printerProfiles.ts:30-45`, tested in `printerProfiles.test.ts` |
| Plate dimensions equal the real printers' usable build area | ASSUMED | hand-entered values; no source cited in the file |
| A removed id is migrated for existing users | IMPLEMENTED (silent fallback) | `printerById` falls back to `default`; the user is not told |

## Open Questions
- JSON allows no comments, so nobody records where each plate size came from; should a `source` field be added (and validated)?
- Display `name` is a product name and never translated (`printerProfiles.ts:14`); the `noBrandNames` guard (`src/noBrandNames.test.ts`) is about slicer names: confirm printer names are intentionally exempt.

## Verification
- Run: `npx vitest run src/plate/printerProfiles.test.ts`
