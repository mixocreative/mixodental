# Step 2, Support area (`src/dental/area`)

## Overview

The aligner's Step 2 ("Support area"), moved out of `components/DentalBar.tsx` and `App.tsx` on 2026-11-30 so the step lives in
one folder: `DentalAreaStep.tsx` is the dock (tool switch, brush radius, area sliders, low-point list, Back/Next or Cancel/Done)
and `useAreaPainting.ts` is what a paint/erase stroke and the four tool keys do. The rules of the area itself are NOT here
(`../manualArea.ts`, `../areaRisk.ts`, `../stages.ts`). No legacy README in this folder.

## Interface

- `DentalAreaStep(props: DentalAreaStepProps)` (`DentalAreaStep.tsx:61`): props are `gesture` (a `dental-area` gesture), `ui: UiState`, `tipCount`, `previewStatus`, tuning fields (`tuning`, `tuningLimits`, `tuningBusy`, `tuningError`, `tuningFixed`, `onTuningChange`), `clickReach`, `risks`/`onShowRisk`, `areaExtra`, `restore`, `send`, `run` (`:35-59`).
- `useAreaPainting({ session, scene, dispatch, send, setStatus })` -> `{ onDentalStroke(unitId, stamps), onAreaCommand(id) }` (`useAreaPainting.ts:14,27`); `AreaCommandId` = `dental.tool.paint|erase|add|select` (`:38`).
- Tool order `AREA_TOOLS = ['select','paint','erase','add']` (`DentalAreaStep.tsx:33`); tool key -> tool map `AREA_TOOL_OF` (`useAreaPainting.ts:32`).

## Invariants

- `onDentalStroke` accepts a stroke only in mode `dental`, stage `area`, for the ACTIVE unit, with at least one stamp (`useAreaPainting.ts:23`). One stroke = one `dental/stamps/add` command = one undo step.
- Picking a tool only ever picks it: `onAreaCommand` sends `setDentalTool`, never a toggle (`useAreaPainting.ts:28-30`; reducer `../dentalReducer.ts:67`).
- The dock holds no rules: each `show...` is one row decided from `ui`/props (`DentalAreaStep.tsx:80,90`); the tool hint comes from the command registry (`resolve('dental.tool.<tool>', ui).hint`, `:90`).
- In Edit's area detour the dock wears Cancel/Done (`area-cancel`, `area-done`), never the step arrows (`DentalAreaStep.tsx:216-224`).
- Next/Done is held off while the area is retuned: `nextUi = tuningBusy ? { ...ui, dentalPreviewReady: false } : ui` (`:98`).

## Side Effects

- `useAreaPainting`: `dispatch({ type: 'dental/stamps/add', unitId, stamps })` and `setStatus('Dental support area painted.' | '... erased.')` (`useAreaPainting.ts:24-25`); `send({ type: 'setDentalTool', tool })` (`:29`).
- `DentalAreaStep`: renders only; presses go out through `run(commandId)` and `send({ type: 'setDentalRadius', radius })`.

## Cross-Module Interactions

- Depends on: `@mixo-geocore/editing/commands` (`resolve`, `UiState`), `../../components/{CommandButton,DentalSteps (noticeText),RangeField,EditBar (ClickReachField, SelectStyleSwitch),Segmented,Panel,Field,RestoreStepButton,hint}`, `../areaRisk` (`AreaRisk` type), `src/i18n`.
- Used by: `src/components/DentalBar.tsx:15,172` (renders the dock; keeps the step badge); `src/App.tsx:106,1087` (`useAreaPainting`, passes `onDentalStroke` to the viewport and `onAreaCommand` into `runCommand`).
- Shared state / events: session events `setDentalTool`, `setDentalRadius`; scene command `dental/stamps/add`; commands `dental.tool.*`, `dental.back`, `dental.generate` (registered in [`../dentalCommands.ts`](../dentalCommands.ts)); session `dentalStage === 'area'`, `dentalEditing`, `dentalRadius`.

## Implemented vs Intended vs Assumed

| Claim | Status | Evidence |
|---|---|---|
| Step 2 is found in one folder | IMPLEMENTED | `DentalAreaStep.tsx`, `useAreaPainting.ts`; wired at `App.tsx:106`, `DentalBar.tsx:15` |
| Stroke ends read live refs, not closed-over state | INTENDED (doc comment) | `useAreaPainting.ts:16-17` (refs are typed `{ readonly current }`; enforcement is the caller passing refs) |
| Comment: tool-pick semantics live in `dental/editingMode.ts` `setDentalTool` | DIVERGES | `useAreaPainting.ts:28` cites `dental/editingMode.ts`; the reducer case is now `dentalReducer.ts:55` (split 2026-12-05) |
| Select is first and the step rests on it | IMPLEMENTED | `AREA_TOOLS` order `DentalAreaStep.tsx:33`; reducer `openDentalArea` sets `tool: 'select'` (`../dentalReducer.ts:104-107`) |
| Area rules (paint mask, risk) are elsewhere | IMPLEMENTED | folder holds no geometry; `../areaRisk.ts`, `../manualArea.ts` |

## Open Questions

- `onDentalStroke` guards on `scene.current.activeUnitId`, not on `session.dentalUnitId`. Can the two differ in a multi-aligner case, so a stroke lands on a unit other than the one Step 2 works on?
- Stale comment path (`dental/editingMode.ts`) should point at `dentalReducer.ts`; left for the owner (no source edits in this task).

## Verification

- Run: `npx vitest run src/dental` (no test files live in this folder; the dock and hook are exercised by the walk, `npm run walk`, Step 2 sections `u5*`/`u9*`).
