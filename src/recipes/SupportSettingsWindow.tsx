// Copyright (c) Mixo Creative.

import type { ComponentProps } from 'react';
import { ConfirmModal } from '../components/ConfirmModal';
import { t } from '../i18n';
import type { LiveSupportSettings } from '@mixo-geocore/host/core/supports/settings';
import type { DentalStructure } from '@mixo-geocore/host/dental/dentalPolicy';
import type { RecipeBook } from './recipeBook';
import { isTypeDefault } from './supportRecipe';
import { RecipeRow } from './RecipeRow';

/**
 * ONE "SUPPORT SETTINGS" WINDOW, TWO DOORS: the gear beside a card's type, and the gear on the Supports step's
 * settings panel (owner, 2026-11-30: "a gear icon next to type to show a modal ... the same mechanism should also be in
 * support edit mode? this is messy"). Fable and Codex agreed its contents (round 20, `docs/design.md`).
 *
 * WHAT EACH DOOR MAY DO, and why they differ:
 * - THE CARD (`door: 'card'`): choose this model's recipe, and read that recipe's numbers. Read-only, because a model
 *   has no numbers of its own until its area is accepted - Auto-gen writes the recipe's then - so an edit here would
 *   have nowhere to live and would be overwritten. A new set of numbers is made at the Supports step and saved there.
 * - THE SUPPORTS STEP (`door: 'step'`): the whole recipe row (choose, Save as new, Update, Delete, Use as default) and
 *   Reset to recipe. The sliders stay in the panel, where the supports change as they move; this window only names,
 *   keeps and restores the numbers.
 *
 * The numbers shown are always THE RECIPE'S (what Reset would put back), so the window reads the same from both doors.
 * Not for a denture: its supports build through their own flow and no recipe is read there (Codex, round 20).
 */
export function SupportSettingsWindow({ name, door, selectedId, book, problem, onChoose, valuesOf, row, edited, onReset, onClose }: {
  /** The model's file name, so the window says whose settings these are. */
  readonly name: string;
  readonly door: 'card' | 'step';
  /** The recipe this model is set to. */
  readonly selectedId: string;
  readonly book: RecipeBook;
  /** The stored recipes could not be read: only Type default is offered (the row says why). */
  readonly problem: boolean;
  readonly onChoose: (recipeId: string) => void;
  /** A recipe's numbers as they would land on this model. */
  readonly valuesOf: (recipeId: string) => { readonly settings: LiveSupportSettings; readonly structure: DentalStructure } | undefined;
  /** The step door's recipe row, acting on the numbers on screen. */
  readonly row?: ComponentProps<typeof RecipeRow>;
  /** The model's numbers differ from its recipe's (a hand change at the Supports step). */
  readonly edited?: boolean;
  /** Put the model's numbers back to its recipe's. Step door only. */
  readonly onReset?: () => void;
  readonly onClose: () => void;
}) {
  const values = valuesOf(selectedId);
  const tipKey: 'pointDiameter' | 'touchDiameter' = values?.settings.contactShape === 'SPHERE' ? 'touchDiameter' : 'pointDiameter';
  const mm = (n: number) => t('{n} mm', { n: Number(n.toFixed(2)) });
  const onOff = (on: boolean) => t(on ? 'On' : 'Off');
  const lines = values ? [
    [t('Tip size'), mm(values.settings[tipKey])],
    [t('Pillar size'), mm(values.settings.pillarDiameter)],
    [t('Lift height'), mm(values.settings.liftHeight)],
    [t('Raft'), onOff(values.settings.raftEnabled)],
    [t('Tree branches'), onOff(values.structure.treeEnabled)],
    [t('Cross-braces'), onOff(values.structure.bracesEnabled)],
  ] as const : [];
  return <ConfirmModal label={t('Support settings')} onCancel={onClose}>
    <div className="settings-window" data-ui={`settings-window-${door}`}>
      <p className="settings-window-title"><strong>{t('Support settings')}</strong> <span className="settings-window-name" title={name}>{name}</span>
        {edited ? <span className="settings-window-edited" data-ui="settings-window-edited">{t('Edited')}</span> : null}</p>
      {door === 'card'
        ? <label className="settings-window-pick">
          <span>{t('Recipe for this model')}</span>
          <select value={selectedId} data-ui="settings-window-recipe" onChange={(event) => onChoose(event.target.value)}>
            {/* An unreadable book: nothing chosen yet, so Built-in settings is a real choice (`RecipeRow`'s trap). */}
            {book.recipes.some((recipe) => recipe.id === selectedId) ? null : <option value="" disabled>{t('Choose…')}</option>}
            {book.recipes.map((recipe) => <option key={recipe.id} value={recipe.id}>
              {isTypeDefault(recipe) ? t('Built-in settings') : recipe.name}{recipe.id === book.defaultId ? ` (${t('my default')})` : ''}</option>)}
          </select>
        </label>
        : row ? <RecipeRow {...row} /> : null}
      {problem ? null : <dl className="settings-window-values" data-ui="settings-window-values">
        {lines.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {door === 'card' ? <p className="help">{t('To change these numbers, open the model, move the sliders at the Supports step and save them as a recipe.')}</p> : null}
      <div className="settings-window-keys">
        {door === 'step' && onReset ? <button type="button" data-ui="settings-window-reset" disabled={!edited}
          title={t('Put this model back to its recipe’s numbers.')} onClick={onReset}>{t('Reset to recipe')}</button> : null}
        <button type="button" className="primary" data-ui="settings-window-close" onClick={onClose}>{t('Close')}</button>
      </div>
    </div>
  </ConfirmModal>;
}
