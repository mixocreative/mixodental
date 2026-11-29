import type { ReactNode } from 'react';
import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import type { Gesture } from '@mixo-geocore/editing/gesture';
import type { SessionEvent } from '@mixo-geocore/editing/session';
import type { DentalTuning } from '@mixo-geocore/host/dental/dentalTuning';
import type { ProfileDefaults } from '@mixo-geocore/host/dental/alignerProfiles';
import { t } from '../../i18n';
import { CommandButton } from '../../components/CommandButton';
import { noticeText } from '../../components/DentalSteps';
import { RangeField } from '../../components/RangeField';
import { ClickReachField, SelectStyleSwitch } from '../../components/EditBar';
import { Segmented } from '../../components/Segmented';
import { Panel } from '../../components/Panel';
import { Field } from '../../components/Field';
import { Icon } from '../../ui/Icon';
import { hint } from '../../components/hint';
import { RestoreStepButton, type StepRestore } from '../../components/RestoreStepButton';
import type { AreaRisk } from '../areaRisk';

/*
 * STEP 2 - SUPPORT AREA: the dock, where the operator marks where supports may grow. Moved out of
 * `components/DentalBar.tsx` on 2026-11-30 (owner: "start with one step", per-step folders, docs/STEPS.md) so Step 2
 * is found in Step 2's folder, as Edit rim is in `dental/rim/` and Step 3 in `dental/supports/`.
 * DentalBar keeps the step's badge, the same way it keeps every step's. Everything here comes from `ui`, the command
 * registry and the props DentalBar already took for this step - nothing new is wired.
 */

/*
 * Step 2's tools. SELECT IS FIRST, and it is what a step opens on: it is the one tool that changes
 * nothing until the operator asks it to, so it is the safe place to rest - the arrow every drawing
 * program opens with. The three that mark the model follow it, in the order of their keys.
 */
const AREA_TOOLS = ['select', 'paint', 'erase', 'add'] as const;

export interface DentalAreaStepProps {
  gesture: Extract<Gesture, { kind: 'dental-area' }>;
  ui: UiState;
  tipCount: number;
  previewStatus: 'idle' | 'loading' | 'ready' | 'error';
  /** The area's strip controls and their limits (the aligner profile); absent: no controls. */
  tuning?: DentalTuning | undefined;
  tuningLimits?: Readonly<ProfileDefaults> | undefined;
  tuningBusy: boolean;
  tuningError: boolean;
  /** The strip cannot be retuned: the area is the operator's paint (`useDentalTuning.tunable`). */
  tuningFixed: boolean;
  onTuningChange?: ((tuning: DentalTuning) => void) | undefined;
  /** The Click reach of the active object, for Add and Select. */
  clickReach?: { value: number; onChange: (value: number, edit?: string) => void } | undefined;
  /** Overhang low points outside the permitted area (the blue spots), listed with Show me. */
  risks?: readonly AreaRisk[] | undefined;
  onShowRisk?: ((risk: AreaRisk) => void) | undefined;
  /** The job's own blocks above Back | Next (the aligner's parts list of a multi-part file). */
  areaExtra?: ReactNode;
  /** The step's Restore action; absent where it has none. */
  restore?: StepRestore | undefined;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}

export function DentalAreaStep({ gesture, ui, tipCount, previewStatus, tuning, tuningLimits, tuningBusy, tuningError, tuningFixed,
  onTuningChange, clickReach, risks, onShowRisk, areaExtra, restore, send, run }: DentalAreaStepProps) {
  /*
   * WHAT THE DOCK SHOWS, decided here in words, so the markup below reads like a page: each `show...` is one row that
   * appears or not, and each line of text is chosen once. Change a rule here; change the look in the markup.
   */
  // Every tool key carries its picture. The icon file is named after the tool, so adding a tool adds
  // `tool-<name>.svg` to src/ui/assets/icons and needs no change here.
  const toolOptions = AREA_TOOLS.map((tool) => {
    const command = resolve(`dental.tool.${tool}`, ui);
    return {
      value: tool,
      label: t(command.label),
      icon: <Icon name={`tool-${tool}`} className="tool-icon" />,
      hint: command.hint,
      ...(command.shortcut ? { shortcut: command.shortcut } : {}),
    };
  });
  const pick = gesture.edit;
  const showSelectStyle = pick !== undefined && pick.kind !== 'add';
  const showClickReach = pick !== undefined && clickReach !== undefined && (pick.kind === 'add' || pick.kind === 'pick');
  const selectionKeys = pick === undefined ? []
    : (['edit.clearSelection', 'edit.deleteSelection'] as const).map((id) => resolve(id, ui)).filter((command) => command.visible);
  const showRisks = risks !== undefined && risks.length > 0;
  /*
   * ONE LINE FOR THE TOOL IN HAND (Fable + Codex review, 2026-11-27). This was one paragraph about painting
   * whatever the tool was - "Drag on the model to paint" under Select. The tool's own hint is that line, already
   * translated and already true for the tool; the build caveat stays as its own short note.
   */
  const toolNote = (AREA_TOOLS as readonly string[]).includes(ui.tool ?? '') ? resolve(`dental.tool.${ui.tool}` as CommandId, ui).hint : undefined;
  // While the preview is not ready, or found nothing, say which - unless the area itself is missing (that notice says so).
  const noArea = gesture.notices.some((notice) => notice.kind === 'no-area');
  const previewLine = noArea || (previewStatus === 'ready' && tipCount > 0) ? undefined
    : previewStatus === 'error' ? 'Could not preview safe support tips. Adjust the area or retry.'
    : previewStatus === 'ready' ? 'No safe support tips were found. Automatic placement is paused.'
    : 'Finding safe support tips…';
  // Next (or Done) waits while the area is being retuned: the tips it would place are about to change.
  const nextUi = tuningBusy ? { ...ui, dentalPreviewReady: false } : ui;

  return <>
  <div className="edit-bar dental-brush">
    {/*
      STEP 2 IS BUILT THE WAY STEP 1 IS: titled widgets down the dock, not a flat run of rows. Each widget
      holds one idea - the tool in hand, then the shape of the area - so the reader can find the one thing
      they came to change. `Panel` falls back to a single column on its own when the dock is narrow, which
      is what makes the dock responsive without a width being chosen for it anywhere.
    */}

    {/*
      THE RESULT LEADS (Fable + Codex review, 2026-11-27): what the marked area gives - the proposed tips - is read
      before the tools that change it. And it is THE ONE NUMBER THIS STEP IS ABOUT, read as a number: it used to sit in
      the middle of a sentence, where it could not be set in the app's figure face or found at a glance.
    */}
    <Field label={t('Proposed support tips')} ui="dental-tip-count" layout="row" className="dental-tip-count">
      <span className="num">{tipCount}</span>
    </Field>

    <Panel title={t('Tool')} ui="dental-tool">
      <div className="edit-row">
        {/* There is always one chosen: a step rests on Select, so the switch is never empty. */}
        <Segmented
          label={t('Dental area tools')}
          value={ui.tool}
          onChange={(tool) => run(`dental.tool.${tool}` as CommandId)}
          options={toolOptions}
        />
        {gesture.brush && (
          <RangeField
            layout="row" label="Brush size" ui="dental-brush-size" unit="{n} mm" hint="Radius of the surface brush"
            min={0.5} max={10} step={0.5} value={gesture.brush.radius}
            onChange={(radius) => send({ type: 'setDentalRadius', radius })}
          />
        )}
        {showSelectStyle && pick && <SelectStyleSwitch gesture={pick} ui={ui} send={send} run={run} />}
        {showClickReach && clickReach && <ClickReachField ui={ui} {...clickReach} />}
        {pick && ui.selection > 0 && <span className="edit-count">{t('{n} selected', { n: ui.selection })}</span>}
        {selectionKeys.map((command) => <CommandButton key={command.id} command={command} run={run} />)}
        {/*
          NO "put it down" KEY HERE. The way out of a tool is Select, which is the first segment of the
          switch above and the thing Esc goes back to - so the key already has its visible twin, and the
          row keeps a control it would otherwise spend on an idea no drawing program has.
        */}
      </div>
    </Panel>

    {tuning && tuningLimits && (
      <Panel title={t('Support area')} ui="dental-area-shape">
        <div className={`edit-row dental-tuning${tuningFixed ? ' is-fixed' : ''}`} role="group" aria-label={t('Aligner contact strip')}>
          <RangeField
            layout="row" label="Area width" ui="dental-area-width" unit="{n} mm" hint="Width of the support area along each edge"
            min={tuningLimits.stripWidthMinMm} max={tuningLimits.stripWidthMaxMm} step={0.1} value={tuning.stripWidthMm} disabled={tuningFixed}
            onChange={(stripWidthMm) => onTuningChange?.({ ...tuning, stripWidthMm })}
          />
          <RangeField
            layout="row" label="Area position" ui="dental-area-position" unit="{n} mm"
            hint="Higher moves the support area farther onto the outer surface; lower moves it toward and across the edge"
            min={tuningLimits.positionMinMm} max={tuningLimits.positionMaxMm} step={0.05} value={tuning.positionMm} disabled={tuningFixed}
            onChange={(positionMm) => onTuningChange?.({ ...tuning, positionMm })}
          />
          <RangeField
            layout="row" label="Support density" ui="dental-support-density" unit="{n}×" hint="Higher density places proposed tips closer together"
            min={tuningLimits.densityMin} max={tuningLimits.densityMax} step={0.1} value={tuning.density} disabled={tuningFixed}
            onChange={(density) => onTuningChange?.({ ...tuning, density })}
          />
        </div>
        {/*
          THE REASON, said where the dead controls were. Without it these three greyed out with no
          explanation, which is the same silence as leaving them live and inert - the operator cannot
          tell "not for this area" from "broken".
        */}
        {tuningFixed && (
          <p className="edit-note" role="note" data-ui="dental-area-fixed">
            {t('These sizes shape a strip around a detected edge. This area is painted, so change it with Paint and Erase.')}
          </p>
        )}
      </Panel>
    )}

    {tuningBusy && <p className="edit-note" role="status">{t('Updating support area and tips…')}</p>}
    {tuningError && <p className="edit-note" role="alert">{t('Could not update the support strip. The previous area is still active.')}</p>}
    {gesture.notices.map((notice) => <p key={notice.kind} className="edit-note" role="alert">{noticeText(notice)}</p>)}

    {showRisks && <>
      <p className="edit-note" role="note">
        {t('Blue spots are overhang low points outside the support area. Extend the area over them, or leave them to the aligner shape.')}
      </p>
      <ul className="problems dental-risks" aria-label={t('Low points outside the support area')}>
        {risks.map((risk) => (
          <li key={risk.id}>
            <span className="problem-kind risk" aria-hidden="true" />
            <span className="problem-text">{t('Low point outside the support area')}</span>
            <button type="button" onClick={() => onShowRisk?.(risk)} {...hint('Frame the camera on this spot')}>{t('Show me')}</button>
          </li>
        ))}
      </ul>
    </>}

    {toolNote && <p className="edit-note" role="note" data-ui="dental-tool-note">{t(toolNote)}</p>}
    <p className="edit-note" role="note">{t('The final build may leave out tips whose supports touch an unapproved face.')}</p>
    {previewLine && <p className="edit-note" role="status">{t(previewLine)}</p>}
    {areaExtra}

    {/*
      PUT IT BACK, as the same round key Step 1 uses rather than a full-width word, which read as a fifth
      action competing with Back and Next. It sits in its own row and NOT inside a widget: the Support
      area widget is only drawn when there is an area to shape, and the step that most needs a way back is
      the one with no area at all.
    */}
    {restore && (
      <div className="edit-row restore-row">
        <RestoreStepButton restore={restore} unique="restore-step-area" round />
      </div>
    )}

    {/* A detour of Edit wears words, like Edit rim: Cancel and Done, never the step arrows. */}
    {ui.dentalEditing ? (
      <div className="edit-row mode-nav">
        <CommandButton command={resolve('dental.back', ui)} run={run} uiName="area-cancel" />
        <CommandButton command={resolve('dental.generate', nextUi)} run={run} uiName="area-done" />
      </div>
    ) : (
      <div className="edit-row step-nav">
        <CommandButton command={resolve('dental.back', ui)} run={run} className="back-key back-key--arrow" labelHidden><Icon name="back" /></CommandButton>
        <CommandButton command={resolve('dental.generate', nextUi)} run={run} className="next-key"><Icon name="next" /></CommandButton>
      </div>
    )}
  </div>
  </>;
}
