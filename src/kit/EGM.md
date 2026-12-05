# Designer's UI catalogue (`src/kit`)

## Overview
A dev-only style-book page: every shared control of the app rendered from the real components in its states, plus an icon sheet. Entry `main.tsx` is served by `kit.html` at the repo root (`/mixodental/kit.html` under `npm run dev`); it is not an input of `npm run build` so nothing here reaches the production bundle (comment `kit/main.tsx:13-16`). No engine is loaded; all values are samples. No `README.md` in this folder.

## Interface
- `Catalogue()` — `Catalogue.tsx` (241 lines): themed + language-switchable sheet of buttons, fields, dial, progress types, job bars, restore button, review line.
- `IconSheet()` — `IconSheet.tsx`: one panel per `ICON_CATALOGUE` entry (resting and, for one-ink icons, pressed), with the file path to edit derived from the catalogue name; `RULES: Record<IconSlot, {title, rule}>`.
- `Section({ title, ui, note?, children })` — `Section.tsx`: the only place the page writes an `h2` (allow-listed in `src/ui/ScreenHeading.test.tsx`).
- `main.tsx`: `startTheme()`, then `createRoot(#kit-root).render(<Catalogue/>)`; imports `fonts.css`, `styles.css`, `items/items.css`, `styles/layout.css`, `styles/theme.css`, `./kit.css` in that cascade order (mirrors `src/main.tsx`).

## Invariants
- Headings/captions are English notes for the designer; the controls' own text goes through `t()` and follows the language switch (`Catalogue.tsx` header comment).
- Page uses real app components (`TiltDial`, `RangeField`, `NumberField`, `Panel`, `Field`, `RestoreStepButton`, `Progress`, `stagedJobBar`, `reviewLine`) — a drift in those shows here, not a copy.
- The icon sheet's file path is derived from the catalogue name so it cannot be wrong; `src/ui/iconCatalogue.test.ts` fails if catalogue and folder disagree.
- Nothing in production code imports `src/kit` (grep of `src/` outside the folder: no match); neither `vite.config.*` nor `package.json` mentions `kit` (grep), so the dev page exists only because Vite serves any root `.html` in dev.

## Side Effects
- `startTheme()` writes `data-theme` and reads/writes `localStorage['mixodental.theme']`; `setLanguage` from the sheet's switcher sets `document.documentElement.lang`.
- Reads `import.meta.glob` icon files via `ui/Icon`. No network, no engine, no worker.

## Cross-Module Interactions
- Depends on: `src/ui/*` (`Icon`, `Art`, `iconCatalogue`, `theme`, `parts/TiltDial`), `src/components/{RangeField,NumberField,Panel,Field,RestoreStepButton}`, `src/progress/*`, `src/denture/progress/StagedProgress`, `src/denture/steps/supports/reviewLineText`, `src/i18n`, `@mixo-geocore/host/workers/jobActivity` (`JobRow` type).
- Used by: `kit.html` (`<script type="module" src="/src/kit/main.tsx">`) only; `Catalogue.test.tsx` renders it.
- Shared state / events: none beyond theme/language globals above.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Kit is dev-server only and not in the production bundle | INTENDED | `kit/main.tsx:13-16`; `kit.html` exists at repo root; `vite.config.*`/`package.json` do not mention kit (grep), so exclusion rests on Vite's default single `index.html` build input |
| `Section` is the single `h2` writer on the page | INTENDED | `Section.tsx` header; allow list lives in `ui/ScreenHeading.test.tsx`, not re-read |
| `jobRow` fixtures match the real `JobRow` shape | IMPLEMENTED | `Catalogue.tsx:44-52` is typed `JobRow`, so a field change fails `tsc` |
| The sheet covers every shared control | ASSUMED | no test enumerates controls; only the icon sheet has a catalogue guard |

## Open Questions
- `kit.html` is excluded from the build only by Vite's single-`index.html` default (no explicit rule found). A future `build.rollupOptions.input` glob would publish it; no test guards this.
- Does anything but `Catalogue.test.tsx` fail when a shared control gains a required prop the sheet doesn't pass?

## Verification
- Run: `npx vitest run src/kit`
