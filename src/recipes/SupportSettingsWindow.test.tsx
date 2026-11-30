import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { defaultSupportSettings } from '@mixo-geocore/host/core/supports/settings';
import { emptyBook } from './recipeBook';
import { recipeFrom } from './supportRecipe';
import { SupportSettingsWindow } from './SupportSettingsWindow';

/*
 * ONE WINDOW, TWO DOORS (round 20). Fable's one test: whichever gear opened it, the same model shows the same recipe
 * and the same numbers - and only the Supports step's door offers to change or save anything.
 */
const thin = recipeFrom('recipe-thin', 'Thin', { ...defaultSupportSettings, pillarDiameter: 1.1 }, { treeEnabled: true, bracesEnabled: false });
const book = { ...emptyBook(), recipes: [...emptyBook().recipes, thin] };
const valuesOf = (id: string) => (id === thin.id
  ? { settings: { ...defaultSupportSettings, pillarDiameter: 1.1 }, structure: { treeEnabled: true, bracesEnabled: false } }
  : undefined);
const row = { book, problem: false, selectedId: thin.id, onChoose: () => {}, onSaveAs: () => true, onUpdate: () => true, onDelete: () => true, onSetDefault: () => true };

const open = (door: 'card' | 'step') => renderToStaticMarkup(<SupportSettingsWindow door={door} name="a.stl" selectedId={thin.id}
  book={book} problem={false} onChoose={() => {}} valuesOf={valuesOf} {...(door === 'step' ? { row, edited: true, onReset: () => {} } : {})}
  onClose={() => {}} />);

describe('the Support settings window', () => {
  it('shows the same recipe numbers from the card and from the Supports step', () => {
    const numbers = (html: string) => html.match(/data-ui="settings-window-values"[\s\S]*?<\/dl>/)?.[0];
    expect(numbers(open('card'))).toContain('1.1 mm');
    expect(numbers(open('card'))).toEqual(numbers(open('step')));
  });

  it('lets the card choose a recipe but not save or change one', () => {
    const card = open('card');
    expect(card).toContain('data-ui="settings-window-recipe"');
    expect(card).not.toContain('Save as new');
    expect(card).not.toContain('data-ui="settings-window-reset"');
  });

  it('gives the Supports step the recipe keys and Reset to recipe, and says when the model was edited', () => {
    const step = open('step');
    expect(step).toContain('Save as new');
    expect(step).toContain('data-ui="settings-window-reset"');
    expect(step).toContain('data-ui="settings-window-edited"');
  });

  /*
   * AN UNREADABLE BOOK (review 2026-12-01): Built-in settings is its only recipe and every card stops until it is chosen.
   * If it is already shown chosen, choosing it fires no change - so nothing may look chosen, from either door.
   */
  it('shows nothing chosen when the book could not be read, so Built-in settings can be picked', () => {
    const lost = emptyBook();
    const selectedValue = (html: string, select: string) => html.match(new RegExp(`data-ui="${select}"[\\s\\S]*?</select>`))?.[0]
      .match(/<option[^>]*selected[^>]*value="([^"]*)"|<option[^>]*value="([^"]*)"[^>]*selected/)?.slice(1).find((v) => v !== undefined);
    const card = renderToStaticMarkup(<SupportSettingsWindow door="card" name="a.stl" selectedId="" book={lost} problem
      onChoose={() => {}} valuesOf={() => undefined} onClose={() => {}} />);
    const step = renderToStaticMarkup(<SupportSettingsWindow door="step" name="a.stl" selectedId="" book={lost} problem
      onChoose={() => {}} valuesOf={() => undefined} row={{ ...row, book: lost, problem: true, selectedId: '' }} onReset={() => {}}
      onClose={() => {}} />);
    expect(selectedValue(card, 'settings-window-recipe')).toBe('');
    expect(selectedValue(step, 'recipe-row-select')).toBe('');
  });
});
