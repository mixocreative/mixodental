# Support recipes (`src/recipes`)

## Overview
A recipe is a named set of support BUILD settings (plus the Tree/Brace switches) the operator keeps on their own device. Auto-gen and the
Supports step build with the recipe chosen for a card (else the device default). Persistence is one `localStorage` key holding a "book";
there is no server. Layers: pure rules (`supportRecipe.ts`), pure storage rules with injected `Storage` (`recipeBook.ts`), the React layer
(`useRecipes.ts`), and two UI parts (`SupportSettingsWindow.tsx`, `RecipeRow.tsx`). "Recipe" is deliberately a new word: "profile" already
means the aligner type and "preset" means LIGHT/MIDDLE/HEAVY. Legacy human notes: `./README.md` (not modified; it is detailed and largely
accurate, and is the source of the owner quotes).

## Interface
- `supportRecipe.ts`: `SupportRecipe {id, name, settings: Partial<LiveSupportSettings>, structure: DentalStructure}` (`:41`), `RECIPE_KEYS` (`:65`, every key of `defaultSupportSettings` except the `NOT_PINNED` list `:52-62`), `TYPE_DEFAULT_ID='type-default'` (`:75`), `typeDefaultRecipe()`, `isTypeDefault`, `recipeFrom(id, name, settings, structure)` (`:83`), `applyRecipe(base, recipe)` (`:103`).
- `recipeBook.ts`: `RecipeBook {version:1, defaultId, recipes}`, `RecipeProblem = 'unreadable' | 'newer'`, `STORAGE_KEY='mixodental.recipes'`, `emptyBook`, `parseRecipeBook(text)` (`:95`), `loadRecipes(storage?)` (`:130`), `saveRecipes(edit, storage?)` (`:157`, returns whether it wrote), `recipeById`.
- `useRecipes.ts`: `useRecipes(storage?)` returning `{book, problem, chosen, choose, resolve(unitId) -> SupportRecipe | 'missing', addRecipe, updateRecipe, removeRecipe, setDefault}`; `Recipes` type (`:125`).
- `SupportSettingsWindow.tsx`: `SupportSettingsWindow({name, door:'card'|'step', selectedId, book, problem, onChoose, valuesOf, row?, edited?, onReset?, onClose})` (`:28`) over `ConfirmModal`. `RecipeRow.tsx`: `RecipeRow({book, problem, selectedId, onChoose, onSaveAs, onUpdate, onDelete, onSetDefault})` (`:35`); `data-ui` names `recipe-row`, `recipe-row-select`.

## Invariants
- `labelText`, `labelOffsetX/Y`, `preset`, `roofSeededModes`, `previewMode`, `eraseRadius`, `autoSnap`, `lowPolyMode` are NEVER pinned (per-unit work or one operator's view); a pinned `labelText` would emboss every aligner (`supportRecipe.ts:51-62`). The key count is pinned by `supportRecipe.test.ts` so an engine release adding a setting fails until a person classifies it.
- `applyRecipe` lets the recipe win only for keys it carries whose JS type matches the base value; unknown/typeless keys keep `base` (`:103-110`).
- `parseRecipe` keeps a stored value only when its `typeof` equals the engine default's, numbers are finite and inside `settingLimits`; rows with bad id/name/settings are dropped; Tree/Brace become strict booleans (`recipeBook.ts:53-86`).
- Type default is always re-inserted first on read, never trusted from the stored document, and filtered out on write (`recipeBook.ts:106-107,169-170`); it cannot be updated or removed (`useRecipes.ts:82,97`).
- An unreadable or newer-version book is a PROBLEM, never an empty book: `parseRecipeBook` returns `emptyBook()` plus `problem`; `saveRecipes` refuses to write when the fresh read has a problem (`recipeBook.ts:162-163`) and returns false.
- `saveRecipes` takes an EDIT applied to a freshly re-read book (not a caller-held list), so a deletion stays deleted and another tab's addition survives (`:157-165`); `useRecipes.commit` advances in-memory state only if the write happened (`:38-41`).
- `resolve(unitId)`: with a `problem` EVERY card is `'missing'` unless that card explicitly chose Type default; otherwise `chosen.get(unitId) ?? book.defaultId`, or `'missing'` if it no longer exists (`useRecipes.ts:56-69`). Callers must treat `'missing'` as a stop, never as defaults (`autoGen/useAutoGen.ts:171` stops the card with `{at:'recipe', because:'missing'}`).
- Selection (`chosen`, unitId -> recipeId) is in-memory per sitting; only the default is remembered. `removeRecipe` re-points cards at the default in the same step (`:99-103`).
- `defaultId` that no longer resolves falls back to Type default on parse and on write (`recipeBook.ts:108-110,165`).

## Side Effects
- Reads/writes `localStorage['mixodental.recipes']` (all access inside try/catch; `globalThis.localStorage` read inside the try because blocked site data throws on property access, `recipeBook.ts:130-137`). `useRecipes` uses `crypto.randomUUID()` for new ids (`useRecipes.ts:73`) and React state.
- The window opens `ConfirmModal` (`../components/ConfirmModal`); copy goes through `t()` from `../i18n` (en/ja/zh-Hant keys in `src/locales`).

## Cross-Module Interactions
- Depends on: ENGINE `@mixo-geocore/host/core/supports/settings` (`defaultSupportSettings`, `settingLimits`, `LiveSupportSettings`, `SettingKey`) and `host/dental/dentalPolicy` (`DentalStructure`); app `../i18n`, `../components/ConfirmModal`.
- Used by: `src/dental/stages.ts` (`alignerSettings(unit, profile, recipe?)` is the ONLY resolver of recipe-vs-type numbers, `:55-74`; `applyRecipeCommands` `:200`), `src/autoGen/{pipeline,useAutoGen}.ts` (per-card recipe, stop on missing), `src/components/{useDentalFlow,DentalReviewBlocks}.ts(x)`, `src/dental/rim/useRimDrawing.ts`, `src/items/ItemRow.tsx` (card gear), `src/App.tsx` (`useRecipes`, dispatches `applyRecipeCommands` at `:1970,:1998,:2393`).
- Shared state / events: a recipe never enters the scene directly; its effect is scene commands from `applyRecipeCommands` (settings written to `unit.settings`, structure to `dental`). `matchesApplied` (in `dental/stages.ts`) decides the "Edited" mark by comparing the unit to the PARSED recipe. localStorage key `mixodental.recipes`.
- Engine boundary: engine settings keys drive `RECIPE_KEYS` automatically (`Object.keys(defaultSupportSettings)`), so a vendor bump that adds a setting changes this module's behaviour without a code change here (test-guarded).

## Implemented vs Intended vs Assumed
| Claim | Status | Evidence |
|---|---|---|
| A card whose recipe is gone stops with `AutoGenStop recipe/missing` | IMPLEMENTED | `autoGen/useAutoGen.ts:171`, type at `autoGen/pipeline.ts:70` |
| Placement and print-angle scan judge the SAME numbers the supports are built from | INTENDED | README "The seam"; the guard is `src/autoGen/pipeline.real.test.ts` (file exists, needs real scans; not run here) |
| README: on-screen names are "Built-in settings" / "My default" | DIVERGES (internal names differ) | code name is still `'Type default'` (`supportRecipe.ts:78`) and `TYPE_DEFAULT_ID`; mapping to the on-screen word is in the window/locales, not read here |
| Recipe from a newer build is read-only | IMPLEMENTED | `recipeBook.ts:104`, `:163` |
| A recipe can silently lose a key (value out of range or wrong type) and keep its name | DIVERGES (documented debt) | `recipeBook.ts:65-76` drops per key; README "Debt" |
| A deletion in a second tab is not seen until this tab writes or reloads | INTENDED (documented) | no polling/`storage` listener in `useRecipes.ts` |
| `useRecipes`, `RecipeRow` have no automated tests | DIVERGES | `SupportSettingsWindow.test.tsx` exists and references `RecipeRow` once (extent of coverage not read); README says "nothing automated" for `RecipeRow` and `useRecipes` |
| Shipped-in-code recipes reach existing devices | DIVERGES (known limit) | `emptyBook()` is used only when nothing is stored (`recipeBook.ts:96`); README says a merge in `loadRecipes` does not exist |
| `addRecipe` hook deps list is complete | ASSUMED | `useCallback` deps `[book, choose, commit]` (`useRecipes.ts:78`) include `book`, which the body does not read: harmless but a rebuild each book change |

## Open Questions
- `SupportSettingsWindow` reuses the engine-level key `contactShape === 'SPHERE'` to pick tip size (`SupportSettingsWindow.tsx:49`): is that string part of a stable engine contract?
- `roofMode` is pinned while `roofSeededModes` is not (documented debt): is there a test that fails if the roof re-seed overwrites a recipe's numbers?
- Which tab "wins" if two tabs call `setDefault` and `removeRecipe` of that id concurrently? (each edit applies to the freshly read book; the default falls back to Type default.)

## Verification
- Run: `npx vitest run src/recipes` (plus `npx vitest run src/dental/stages.test.ts src/autoGen/pipeline.real.test.ts` for the seam)
