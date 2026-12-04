import type { CommandId, UiState } from '@mixo-geocore/editing/commands';
import { noticeText } from '../../components/DentalSteps';
import { isRimStep } from '../dentalPredicates';
import type { DentalNotice } from '../dentalSession';
import { Icon } from '../../ui/Icon';
import { resolve } from '@mixo-geocore/editing/commands';
import { CommandButton } from '../../components/CommandButton';
import { Panel } from '../../components/Panel';
import { Field } from '../../components/Field';
import { t } from '../../i18n';
import { kindText } from '../../denture/kindText';
import { rimDoneReason, rimLoopText } from './rimStepText';

/*
 * The dock of rim define mode: the Step 1 detour where the operator draws the rim detection could not find.
 *
 * Built the way Step 1 and Step 2's docks are - titled `Panel` widgets, a readout in the mono face, prose
 * ranged left - and ordered the way this mode works: what has been drawn, then the keys that act on it,
 * with Done as the step's one primary at the foot. There is no tool row, because there is one tool and
 * the target under the press decides what it does.
 *
 * Everything it shows comes from `ui` and the command registry, so the labels, hints, shortcuts and
 * disabled reasons are the registry's in every language, and this file holds no wording of its own
 * (`rimStepText.ts` has the sentences).
 */

/** Stable `data-ui` names for the keys a walk presses (the others take the registry's default). */
const RIM_KEY_NAMES: Partial<Record<CommandId, string>> = { 'dental.rim.detect': 'rim-detect', 'dental.rim.snap': 'rim-snap' };

export function DentalRimStep({ ui, run, notices = [] }: {
  ui: UiState;
  run: (id: CommandId) => void;
  /** What orientation found on the way in; the mode opened because it found no rim. */
  notices?: readonly DentalNotice[];
}) {
  const anchors = ui.dentalRimAnchors ?? 0;
  const closed = ui.dentalRimClosed ?? false;
  // Why Done is off, said once here as well as on the key, because the reason is the step's whole state.
  const blocked = rimDoneReason(ui);
  const rimCase = ui.dentalRimCase ?? 'edit';
  /*
   * WHAT THIS VISIT IS, first thing - it is no longer always "detection found nothing" (that line used to show on
   * every visit, a redraw included). Edit rim opens on the rim in force (docs/EDIT-WORKFLOW-PLAN.md section 7).
   */
  const why = rimCase === 'detected' ? 'This rim was detected. Its edge is drawn on the model.'
    : rimCase === 'by-hand' ? 'Drawing by hand replaces the detected support area; you then paint where supports may go.'
    : rimCase === 'edit' ? 'Edit the rim: drag a point, click the line to add one, Detect again, or Clear to draw it by hand.'
    : ui.dentalKind === 'denture' ? 'No rim was detected on this denture. Place points along the rim, then press Done.'
    : kindText('Orientation could not find a rim on this aligner, so you draw it here.', ui.dentalKind);

  return <aside className="dental-side" data-ui="dental-rim-panel" aria-label={t('Edit rim')}>
    <div className="dental-scroll">
      {/*
        WHY THE OPERATOR IS HERE, first thing. A drawing dock appearing unannounced reads as a fault in the app.
        Said once, in the dock they are about to use, rather than as a notice to dismiss before they can start.
      */}
      <p className="edit-note" data-ui="rim-why" role="status">{t(why)}</p>
      {/*
        THE DETECTED RIM IS SHOWN, NOT EDITED: its edge is the support area's outline, which no drawing can
        reproduce, so the two ways on are named here - draw by hand (its cost on the key), or Cancel.
      */}
      {rimCase === 'detected' ? <div className="edit-row" data-ui="rim-detected-keys">
        <CommandButton command={resolve('dental.rim.drawByHand', ui)} run={run} className="danger" uiName="rim-draw-by-hand" />
        <CommandButton command={resolve('dental.rim.detect', ui)} run={run} uiName="rim-detect" />
      </div> : null}
      {/* Anything else orientation found still applies to the shape being drawn on. */}
      {notices.map((notice) => <p key={notice.kind} className="edit-note" data-ui="rim-notice" role="alert">{noticeText(notice, ui.dentalKind)}</p>)}
      {/*
        THE TOOL PANEL IS GONE, AND THAT IS THE FEATURE (owner, 2026-11-09). Place and Adjust were two
        tools whose meaning flipped on whether the loop was closed - Place could do nothing at all to a
        closed one, so a seeded rim opened on a dead control. The target under the press decides now
        (`rimTarget.ts`), so there is nothing to choose and nothing to show: the badge says what a press
        will do, and the hovering ghost shows where it would land.
      */}

      {rimCase === 'detected' ? null : <Panel title={t('The rim')} ui="rim-shape">
        {/*
          The two facts an operator checks over and over, as two readouts rather than one sentence: how
          many points are down, and whether the loop is joined. `dental-tip-count` is the same readout
          Step 2 gives its tip count, so the number wears the app's own number face.
        */}
        <Field label={t('Points')} ui="rim-point-count" layout="row" className="dental-tip-count" readOnly>
          <span className="num">{anchors}</span>
        </Field>
        <Field label={t('Loop')} ui="rim-loop-state" layout="row" readOnly>
          <span>{t(rimLoopText(closed))}</span>
        </Field>
        <div className="edit-row">
          {/*
            Close loop, then the two that take something away, narrowest first: Delete point acts on the
            one anchor picked out, Clear takes the whole drawing. Delete point is a `.danger` OUTLINE and
            Clear is plain, per the house rule - the one filled control in this mode is Done.
          */}
          {/* Snap rim first: it is the other way to make the whole drawing, and it stays pressed (ink) while armed. */}
          {(['dental.rim.snap', 'dental.rim.close', 'dental.rim.deletePoint', 'dental.rim.clear', 'dental.rim.detect'] as const)
            .map((id) => resolve(id, ui))
            .filter((command) => command.visible)
            .map((command) => <CommandButton key={command.id} command={command} run={run} uiName={RIM_KEY_NAMES[command.id]} />)}
        </div>
        {/*
          The refusal, in words, where the reader is looking - not only as a tooltip on a greyed key. It is
          a tinted note, not muted help text: it is the reason the step cannot finish, so it should not
          read as a footnote. Same shape as the plate's "not placed" note. Prose ranged left, as always.
        */}
        {blocked ? <p className="rim-blocked" data-ui="rim-blocked" role="status">{t(blocked)}</p> : null}
      </Panel>}
    </div>

    <div className="dental-footer">
      <section className="dental-block dental-finish">
        {/*
          CANCEL AND DONE, not an arrow and Done. This is a mode, not a step: its two ways out are finish
          it and leave it, so the way out wears a word like the way on, and neither pretends to be the
          step arrow that would take the operator somewhere else entirely.
        */}
        {/* ...except Rim as an aligner's Step 1 (round 39): a STEP, so the step arrow back to the files and Next. */}
        <div className={isRimStep(ui) ? 'edit-row step-nav' : 'edit-row mode-nav'}>
          {isRimStep(ui)
            ? <CommandButton command={resolve('dental.back', ui)} run={run} className="back-key back-key--arrow" labelHidden uiName="rim-back"><Icon name="back" /></CommandButton>
            : <CommandButton command={resolve('dental.back', ui)} run={run} uiName="rim-cancel" />}
          {/* No Done on the detected rim alone: there is nothing of the operator's to finish (`drawingRim`). */}
          {resolve('dental.rim.done', ui).visible ? <CommandButton command={resolve('dental.rim.done', ui)} run={run} /> : null}
        </div>
      </section>
    </div>
  </aside>;
}
