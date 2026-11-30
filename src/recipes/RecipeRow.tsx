// Copyright (c) Mixo Creative.

import { useState } from 'react';
import { t } from '../i18n';
import { isTypeDefault } from './supportRecipe';
import type { RecipeBook } from './recipeBook';

/**
 * MAKING AND KEEPING A SUPPORT RECIPE, in Step 3 where the settings already are.
 *
 * Owner, 2026-11-19: *"Use be able to add new support setting profile so auto gen use it."* This is
 * the whole of that, in one row under the sliders.
 *
 * WHY HERE AND NOT A MANAGER SCREEN. The numbers are on this panel; "remember these" is the sentence
 * an operator says while looking at them. A separate screen would mean leaving the model, finding
 * the settings again out of context, and typing them a second time - which is how a recipe comes to
 * differ from the supports it was named after.
 *
 * EDITING IS PICK, ADJUST, UPDATE. There is no edit mode and no second form: the sliders above ARE
 * the editor, so a recipe is changed by selecting it, moving a slider and pressing Update. Type
 * default is the one entry that cannot be updated or deleted - it is this app's behaviour rather
 * than the operator's data.
 *
 * THE KEYS SAY "RECIPE" OUT LOUD, and that is not padding. This row lives in the SAME panel as
 * Support Edit Mode, whose own key is **Delete** and means "delete the selected supports". Two
 * controls with one word on one screen is ambiguous for an operator, worse for a screen reader, and
 * it broke the walk's locator outright - which is how it was found, on the gate, rather than by a
 * reader. `data-ui` names were already unique; the visible labels were not, and the labels are what
 * a person acts on.
 *
 * EVERY WRITE REPORTS WHETHER IT STUCK. `saveRecipes` refuses to write over a book it could not read
 * or one from a newer version, and an operator who is not told is an operator who finds out a week
 * later that their recipe was never there.
 */
export function RecipeRow({ book, problem, selectedId, onChoose, onSaveAs, onUpdate, onDelete, onSetDefault }: {
  readonly book: RecipeBook;
  /** The stored list could not be read, so only Type default is offered and nothing may be written. */
  readonly problem: boolean;
  readonly selectedId: string;
  readonly onChoose: (recipeId: string) => void;
  /** Save what is on screen as a new recipe. Returns false when nothing was written. */
  readonly onSaveAs: (name: string) => boolean;
  readonly onUpdate: (recipeId: string) => boolean;
  readonly onDelete: (recipeId: string) => boolean;
  readonly onSetDefault: (recipeId: string) => boolean;
}) {
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);
  const selected = book.recipes.find((recipe) => recipe.id === selectedId);
  const builtIn = selected === undefined || isTypeDefault(selected);
  /** Run a write and remember whether it stuck, so the row can say so rather than look successful. */
  const attempt = (write: () => boolean) => { setFailed(!write()); };

  return <div className="recipe-row" data-ui="recipe-row">
    <label className="recipe-row-pick">
      <span>{t('Support recipe')}</span>
      <select data-ui="recipe-row-select" value={selectedId} onChange={(event) => onChoose(event.target.value)}>
        {/*
          TRAP (review 2026-12-01): with an unreadable book the only option is Built-in settings, and it was already
          shown chosen - so choosing it fired no change, and Auto-gen stayed stopped with "choose one" on every card.
          The caller passes '' then, and this empty first option makes Built-in settings a real choice.
        */}
        {selected === undefined ? <option value="" disabled>{t('Choose…')}</option> : null}
        {book.recipes.map((recipe) => (
          <option key={recipe.id} value={recipe.id}>{isTypeDefault(recipe) ? t('Built-in settings') : recipe.name}{recipe.id === book.defaultId ? ` (${t('my default')})` : ''}</option>
        ))}
      </select>
    </label>

    {/*
      THE NAME FIELD IS THE ONLY INPUT, and Save as new is off until it holds something: a list of
      recipes called "Recipe" is a list nobody can choose from.
    */}
    <div className="recipe-row-keys">
      <input className="recipe-row-name" data-ui="recipe-row-name" value={name} maxLength={40}
        aria-label={t('Name for a new support recipe')} placeholder={t('New recipe name')}
        onChange={(event) => setName(event.target.value)} />
      <button type="button" data-ui="recipe-row-save" disabled={problem || name.trim() === ''}
        title={problem ? t('Your saved support recipes could not be read on this device, so nothing can be saved.') : t('Save these settings under this name, and use it for this model.')}
        onClick={() => attempt(() => {
          // The name is kept when the save did not stick, so the operator does not type it again (review 2026-12-01).
          const saved = onSaveAs(name);
          if (saved) setName('');
          return saved;
        })}>{t('Save as new')}</button>
      <button type="button" data-ui="recipe-row-update" disabled={problem || builtIn}
        title={builtIn ? t('The built-in settings cannot be changed. Save these settings as a new recipe instead.') : t('Replace the settings in this recipe with the ones on screen.')}
        onClick={() => attempt(() => onUpdate(selectedId))}>{t('Update recipe')}</button>
      <button type="button" className="danger" data-ui="recipe-row-delete" disabled={problem || builtIn}
        title={builtIn ? t('The built-in settings cannot be removed.') : t('Remove this recipe from this device.')}
        onClick={() => attempt(() => onDelete(selectedId))}>{t('Delete recipe')}</button>
      <button type="button" data-ui="recipe-row-default" disabled={problem || book.defaultId === selectedId}
        title={t('Use this recipe for every model that has not been given its own.')}
        onClick={() => attempt(() => onSetDefault(selectedId))}>{t('Set as my default')}</button>
    </div>

    {problem ? <p className="help" role="note" data-ui="recipe-row-problem">
      {t('Your saved support recipes could not be read on this device, so only the built-in settings are offered.')}
    </p> : null}
    {failed ? <p className="edit-note" role="alert" data-ui="recipe-row-failed">
      {t('That could not be saved on this device, so nothing was changed.')}
    </p> : null}
  </div>;
}
