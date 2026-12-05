# UI primitives (`src/ui`)

## Overview
The small shared pieces "a designer can change without reading TypeScript" (legacy `./README.md`; not modified): file-driven icons and art, the theme switch, CSS-token-to-number colour reading for the 3D view, the renderer switch, three shared controls, and a large set of guard tests that police the stylesheet and icon folder. App screens live in `src/components`, not here. Child: [parts](./parts/EGM.md) (the print-angle dial). Asset folders `assets/icons/` and `assets/art/` hold only SVG (+ a 2.8 MB `ui.ai` Illustrator source) and have their own legacy READMEs ([icons](./assets/icons/README.md), [art](./assets/art/README.md)); they have no code, so no EGM.

## Interface
- `Icon({ name, className })` — `Icon.tsx:39`. Reads `./assets/icons/*.svg` via `import.meta.glob(..., '?raw', eager)` (`Icon.tsx:9`), inlines the SVG with `dangerouslySetInnerHTML`; unknown name renders `null` plus a DEV `console.warn`.
- `Art({ name, className })` — `Art.tsx:40`. Same for `./assets/art/*.svg`, but keeps the file's own colours (`scopeNames`, not `scopeIcon`).
- `scopeIcon(name, body, viewBox?)` (`iconSvg.ts:95`) / `scopeNames(...)` (`:92`): prefix class names/ids per file, delete the full-canvas artboard rect, and (icon only) rewrite every colour to `currentColor`.
- `ICON_CATALOGUE: IconEntry[]` (`iconCatalogue.ts:65`), `IconSlot` (`:20`), `IconSource` (`:39`), `IconEntry` (`:53`): what every icon file is for.
- `THEMES`, `Theme`, `DEFAULT_THEME = 'instrument'`, `themeFromSearch`, `readTheme`, `applyTheme`, `startTheme` — `theme.ts` (`startTheme` is the entry; `applyTheme('paper')` removes `data-theme`, any other sets `dataset.theme`).
- `NEUTRAL_COLOUR`, `parseHexColour`, `hexString`, `tokenColour(name)`, `tokenCss(name)`, `tokenRevision`, `refreshTokenColours`, `subscribeTokens` — `tokenColour.ts`; `useTokenRevision()` (`useTokenRevision.ts:5`) wraps it in `useSyncExternalStore`.
- `RENDERERS`, `DEFAULT_RENDERER = 'three'`, `rendererFromSearch`, `readRenderer` — `renderer.ts`.
- `useSlowJob(busy, afterMs = 450)` — `useSlowJob.ts:16`.
- `ChoiceKey({ icon, label, note?, ui, pressed?, onChoose })` — `ChoiceKey.tsx:20`; `ScreenHeading({ children })` — `ScreenHeading.tsx:25` (measures its widest wrapped line and sets `style.width`; ResizeObserver on the parent + `document.fonts.ready`).
- Child contract: [./parts/EGM.md](./parts/EGM.md) — `TiltDial`, `tiltDialGeometry`.

## Invariants
- Every icon is one-ink: `scopeIcon` replaces all colour literals with `currentColor`; art keeps colour (`iconSvg.ts:20-25`, `Art.tsx` header).
- No colour literal in TSX/CSS: enforced by `noColourLiterals.test.ts`; every `var(--x)` is declared (`cssTokens.test.ts`); `docs/ui-styling.md` lists every custom property (`uiStylingDoc.test.ts`).
- A file in `assets/icons/` must have a catalogue entry and vice versa (`iconCatalogue.test.ts`); icon house rules in `icons.test.ts`.
- The Japanese UI font subset contains every character used in `src/locales/ja.ts` (`japaneseSubset.test.ts`, subset file `src/assets/fonts/japanese-subset.txt`).
- `Icon.tsx`/`Art.tsx` throw at module load if a file has no `<svg>` root (`Icon.tsx:21`; `Art.tsx:29`) — a bad designer drop fails the whole bundle at import, not at the one render.
- `readRenderer()` is read once by App at module load; not remembered in storage (deliberate), unlike theme (`renderer.ts` header; `App.tsx` `const Viewport = readRenderer() === 'babylon' ? …`).
- Screens use `ScreenHeading`, and its call-site count is asserted (`ScreenHeading.test.tsx`).
- `tokenColour()` returns `NEUTRAL_COLOUR` (0x808080) outside a browser or on an unparseable token (`tokenColour.ts` `parseHexColour`); only `#rgb`/`#rrggbb` tokens parse (`rgb()`/`hsl()` tokens silently go grey).

## Side Effects
- `applyTheme` writes `document.documentElement` `data-theme` and `localStorage['mixodental.theme']` (try/catch'd), then `refreshTokenColours()` (`theme.ts`).
- `subscribeTokens` lazily installs two `MutationObserver`s (root attributes `style|class|data-theme|lang`; `<head>` `<style>/<link>` changes) and sets the global `window.mixoRefreshTokens` (`tokenColour.ts:61`).
- `useSlowJob` sets and clears a `window.setTimeout`.
- `ScreenHeading` writes inline `style.width` on its `h2`.
- `Icon`/`Art` module load parses every SVG eagerly (bundle size and startup cost grow with the folder).
- Tests in this folder read the filesystem/stylesheets (`cssSelectorLists`, `cssTokens`, `layoutFile`, `uiStylingDoc`).

## Cross-Module Interactions
- Depends on: `src/styles.css`, `src/styles/{theme,layout}.css` (tokens; read by the guard tests), `docs/ui-styling.md`, `src/locales/ja.ts` (subset test), vite `import.meta.glob`.
- Used by: `src/main.tsx` (`startTheme`, line 17), `src/App.tsx` (`Icon`, `readRenderer`, `useSlowJob`, `tokenCss`), `src/kit/*` (catalogue, `startTheme`), `src/items/ItemsPage.tsx` (`Icon`, `ScreenHeading`), 3D view code (`tokenColour`/`useTokenRevision`: `src/components/viewport/{style,sceneColours,gizmoStyle,PrintAngleArc,supportLayers}`, `BabylonObjectViewport.tsx`), `src/components/PurposeKeys.tsx` (`ChoiceKey`).
- Shared state / events: `data-theme` attribute and `localStorage['mixodental.theme']`; `window.mixoRefreshTokens`; module-level `revision`/`listeners` in `tokenColour.ts`.

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| Replacing an SVG file changes the app with no code change | IMPLEMENTED | `Icon.tsx:9` and `Art.tsx:19` glob the folder eagerly |
| A theme switch recolours the DOM and the 3D scene together | IMPLEMENTED | `applyTheme` calls `refreshTokenColours()` (`theme.ts`); observer also watches `data-theme` (`tokenColour.ts`) |
| Renderer choice is never persisted | IMPLEMENTED | `renderer.ts` has no storage access |
| README says "24 files" in this folder | DIVERGES | README line 3 vs 30 directory entries (incl. tests, assets/, parts/) |
| README says `ChoiceKey` serves "the aligner types" on a type screen | DIVERGES | `ChoiceKey.tsx` header vs `src/scenes/EGM.md`: the type screen is gone (`StartScreenId = 'drop'\|'items'\|'file'`, `components/StartScreen.tsx:17`) |
| `iconSvg` "removes the artboard rect so no stylesheet can paint it" | INTENDED | `iconSvg.ts` header; behaviour is exercised in `iconSvg.test.ts`, regex not re-read here |
| Icon/art SVG inner HTML is trusted (designer-supplied, repo-resident) | ASSUMED | `dangerouslySetInnerHTML` at `Icon.tsx:45`, `Art.tsx:46`; no sanitiser, `scopeIcon` is not a security filter (`<script>`/`on*` attributes are not stripped by what was read) |
| `useSlowJob`'s 450 ms suits every caller | ASSUMED | `useSlowJob.ts` doc comment ("one value suits every caller"), no per-caller evidence |
| i18n: new UI strings here need ja/zh-Hant entries | INTENDED | README "Rules for editing"; enforced by `src/i18n.test.ts`, not in this folder |

## Open Questions
- Should `parseHexColour` accept `rgb()`/`hsl()` tokens? A token written in another notation silently renders grey in the 3D view.
- `ui.ai` (2.8 MB, `assets/icons/ui.ai`) is a source file inside a glob-adjacent folder; is it excluded from the build by the `*.svg` glob only?
- Two `parse` copies (`Icon.tsx`, `Art.tsx:26-36`) duplicate attribute handling (`OWN_ATTRS`, `propName`); intended drift guard unknown.

## Verification
- Run: `npx vitest run src/ui`
