import type { ReactNode } from 'react';
import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import type { Gesture } from '@mixo-geocore/editing/gesture';
import type { SessionEvent } from '@mixo-geocore/editing/session';
import { stepOneText } from '../denture/steps/orient/stepOneText';
import { jobKindOf, wordKindOf } from '../denture/jobKind';
import { t, type Lang } from '../i18n';
import type { DentalTuning } from '@mixo-geocore/host/dental/dentalTuning';
import type { ProfileDefaults } from '@mixo-geocore/host/dental/alignerProfiles';
import { CommandButton } from './CommandButton';
import { DentalAlignerPrompt, noticeText } from './DentalSteps';
import { OrientationBar, type DentalFreeControls } from './OrientationBar';
import { DentalSupportsStep, type DentalReview } from './DentalSupports';
import { DentalRimStep } from '../dental/rim/DentalRimStep';
import { rimNowText } from '../dental/rim/rimStepText';
import { RangeField } from './RangeField';
import { ClickReachField, SelectStyleSwitch } from './EditBar';
import { Segmented } from './Segmented';
import { Panel } from './Panel';
import { Field } from './Field';
import { Icon } from '../ui/Icon';
import type { DentalTiltState } from './useDentalFlow';
import type { AreaRisk } from '../dental/areaRisk';
import { hint } from './hint';
import { RestoreStepButton, type StepRestore } from './RestoreStepButton';
import { DentureReviewPanel, type DentureReviewInput } from '../denture/steps/supports/DentureReviewPanel';
import { kindText } from '../denture/kindText';

/*
 * Step 2's tools. SELECT IS FIRST, and it is what a step opens on: it is the one tool that changes
 * nothing until the operator asks it to, so it is the safe place to rest - the arrow every drawing
 * program opens with. The three that mark the model follow it, in the order of their keys.
 */
const AREA_TOOLS = ['select', 'paint', 'erase', 'add'] as const;

/*
 * THE STEP'S TITLE IS ITS JOB, then where it sits: "Print angle · 1 / 3" (owner, 2026-11-21: "is 'STEP 1' still
 * relevant?"). The job names are the glossary's, already in every language; the count is digits. A denture
 * has two steps, an aligner three.
 */
function stepTitle(job: string, at: number, of: number): string {
  return `${t(job)} · ${at} / ${of}`;
}

/*
 * CLOSE, top right of the step's card: the header's "Your files", moved where the work is (owner, 2026-11-21).
 * It is NOT `exit`: the session is kept exactly as it is and opening the row again resumes (App.tsx `openFiles`, the header key's own handler).
 *
 * OUTSIDE THE STATUS REGION: `role="status"` is on `.edit-badge-text`, the three text lines, and this button
 * is beside it, so a screen reader announcing a new instruction does not read "Your files" with it (Fable's
 * review, 2026-11-21). The wrapper inherits the badge's layout (`.edit-badge-text` in styles.css), so the
 * lines sit exactly where they did.
 */
function CloseStep({ onClose }: { onClose: (() => void) | undefined }) {
  return onClose ? <button type="button" className="step-close" data-ui="step-close" aria-label={t('Your files')} title={t('Your files')} onClick={onClose}>×</button> : null;
}

/** Dental Auto Generate chrome: review the detector first, then mark only permitted support area. */
export function DentalBar({ gesture, unitName, ui, tipCount = 0, previewStatus = 'loading', reviewReady = true,
  lang = 'en', selectedName, onFiles, onUseSelected, onClose, tuning, tuningLimits, tuningBusy = false, tuningError = false, tuningFixed = false, onTuningChange,
  review, clickReach, tilt, onTilt, free, restore, orientExtra, dentureReview, areaExtra, risks, onShowRisk, send, run }: {
  gesture: Extract<Gesture, { kind: 'dental-aligner' | 'dental-rim' | 'dental-area' | 'dental-review' }>;
  lang?: Lang;
  /** Step 1: the object selected on the plate, offered as the aligner without a drop. */
  selectedName?: string;
  /** Close the step to the files, keeping the work (the header's "Your files" while a dental step is open). */
  onClose?: () => void;
  onFiles?: (files: File[]) => void;
  onUseSelected?: () => void;
  unitName: string | undefined;
  ui: UiState;
  tipCount?: number;
  previewStatus?: 'idle' | 'loading' | 'ready' | 'error';
  reviewReady?: boolean;
  /** The area's strip controls and their limits (the aligner profile); absent: no controls. */
  tuning?: DentalTuning | undefined;
  tuningLimits?: Readonly<ProfileDefaults> | undefined;
  tuningBusy?: boolean;
  tuningError?: boolean;
  /**
   * The strip cannot be retuned, because the area is the operator's paint rather than a strip around
   * a detected edge (`useDentalTuning.tunable`). Shown-and-disabled with the reason, per the house
   * rule - the controls still say what tuning IS, and vanishing would teach that silently.
   */
  tuningFixed?: boolean;
  onTuningChange?: (tuning: DentalTuning) => void;
  /** Step 3's settings, results and actions. */
  review?: DentalReview;
  /** The Click reach of the active object, for Add and Select in Step 2. */
  clickReach?: { value: number; onChange: (value: number, edit?: string) => void };
  /** Step 1's print-angle search (of the aligner in the step) and its slider. */
  tilt?: DentalTiltState | undefined;
  onTilt?: (index: number) => void;
  /** Step 1: Free transform (PD.11 S6); the big print-angle number is hidden while it is on. */
  free?: DentalFreeControls;
  /** The step's Restore action (back to the way the step began); absent where a step has none. */
  restore?: StepRestore;
  /** Step 1: the job's own lines under the dial (the denture's live tip legend). */
  orientExtra?: ReactNode;
  /** The denture's supports step: its build, settings and their change (its own panel, `DentureReviewPanel`). */
  dentureReview?: DentureReviewInput | undefined;
  /** Step 2: the job's own blocks above Back | Next (the aligner's parts list of a multi-part file). */
  areaExtra?: ReactNode;
  /** Step 2: overhang low points outside the permitted area (the blue spots), listed with Show me. */
  risks?: readonly AreaRisk[];
  onShowRisk?: (risk: AreaRisk) => void;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
}) {
  if (gesture.kind === 'dental-aligner') {
    const words = stepOneText(gesture.profile, lang);
    return <>
    <div className="edit-frame" aria-hidden="true" />
    <div className="edit-badge">
      <CloseStep onClose={onClose} />
      <div className="edit-badge-text" role="status">
        <strong>{stepTitle(words.title, 1, jobKindOf(gesture.profile) === 'denture' ? 2 : 3)}</strong><span>{gesture.phase === 'ready' ? unitName : words.profileName}</span>
        <b>{gesture.phase === 'ready' ? t(words.ready) : t(words.waiting)}</b>
      </div>
    </div>
    {gesture.phase === 'ready'
      ? <OrientationBar notices={gesture.notices} profile={gesture.profile} lang={lang} ui={ui} send={send} run={run}
        tilt={tilt} onTilt={onTilt} free={free} restore={restore}>{orientExtra}</OrientationBar>
      : <>
        <div className="edit-bar"><div className="edit-row">
          <CommandButton command={resolve('dental.back', ui)} run={run} className="back-key back-key--arrow" labelHidden><Icon name="back" /></CommandButton>
        </div></div>
        <DentalAlignerPrompt phase={gesture.phase} notices={gesture.notices} selectedName={selectedName} kind={wordKindOf(gesture.profile)}
          onFiles={(files) => onFiles?.(files)} onUseSelected={() => onUseSelected?.()} />
      </>}
  </>;
  }
  /*
   * Rim define mode. Its badge names the mode and what the tool in hand does, as every tool mode's does.
   * WHY it opened is said in the dock, not here: the badge is one line over the viewport and the reason
   * is a sentence, and the dock is where the operator is about to work anyway.
   */
  if (gesture.kind === 'dental-rim') return <>
    <div className="edit-frame" aria-hidden="true" />
    <div className="edit-badge">
      <CloseStep onClose={onClose} />
      <div className="edit-badge-text" role="status">
        <strong>{t('Edit rim')}</strong><span>{unitName}</span>
        <b>{t(rimNowText(ui))}</b>
      </div>
    </div>
    <DentalRimStep ui={ui} run={run} notices={gesture.notices} />
  </>;
  if (gesture.kind === 'dental-review') {
    const kind = ui.dentalKind ?? 'aligner';
    return <>
    <div className="edit-frame" aria-hidden="true" />
    <div className="edit-badge">
      <CloseStep onClose={onClose} />
      <div className="edit-badge-text" role="status">
        {/* EDIT HAS NO STEP NUMBER: it is not a place in a sequence (docs/EDIT-WORKFLOW-PLAN.md section 7). */}
        <strong>{ui.dentalEditing ? t('Editing') : kind === 'denture' ? stepTitle('Supports', 2, 2) : stepTitle('Supports', 3, 3)}</strong><span>{unitName}</span>
        <b>{ui.dentalEditing ? t('Move, add or remove supports and change their settings. Press Done to keep your changes, or Discard changes.')
          : t(kindText('Review the supports, adjust the settings, then press Export STL.', kind))}</b>
      </div>
    </div>
    {review && kind === 'denture' && dentureReview
      ? <DentureReviewPanel gesture={gesture.edit} ui={ui} review={review} ready={reviewReady} send={send} run={run} restore={restore} denture={dentureReview} />
      : review ? <DentalSupportsStep gesture={gesture.edit} ui={ui} review={review} ready={reviewReady} send={send} run={run} restore={restore} /> : null}
  </>;
  }
  return <>
    <div className="edit-frame" aria-hidden="true" />
    <div className="edit-badge">
      <CloseStep onClose={onClose} />
      <div className="edit-badge-text" role="status">
        {/* In Edit this is a DETOUR, not Step 2: no number, and its keys are Cancel and Done (docs/EDIT-WORKFLOW-PLAN.md part 4). */}
        <strong>{ui.dentalEditing ? t('Edit support area') : stepTitle('Support area', 2, 3)}</strong><span>{unitName}</span>
        <b>{ui.dentalEditing ? t('Paint or erase where supports may grow. Done builds the supports again; Cancel leaves the area as it was.')
          : gesture.notices.some((notice) => notice.kind === 'no-area') ? t('No support area was detected. Mark it, then press Next.') : t('Support area is marked. Press Next, or paint to adjust.')}</b>
      </div>
    </div>
    <div className="edit-bar dental-brush">
      {/*
        STEP 2 IS BUILT THE WAY STEP 1 IS: titled widgets down the dock, not a flat run of rows. Each widget
        holds one idea - the tool in hand, then the shape of the area - so the reader can find the one thing
        they came to change. `Panel` falls back to a single column on its own when the dock is narrow, which
        is what makes the dock responsive without a width being chosen for it anywhere.
      */}
      {/*
        THE RESULT LEADS (Fable + Codex review, 2026-11-27): what the marked area gives - the proposed tips - is read
        before the tools that change it. Next is in the footer as before; the tools and sliders stay where they were.
      */}
      <Field label={t('Proposed support tips')} ui="dental-tip-count" layout="row" className="dental-tip-count">
        <span className="num">{tipCount}</span>
      </Field>
      <Panel title={t('Tool')} ui="dental-tool">
      <div className="edit-row">
        {/* There is always one chosen: a step rests on Select, so the switch is never empty. */}
        <Segmented label={t('Dental area tools')} value={ui.tool} onChange={(tool) => run(`dental.tool.${tool}` as CommandId)}
          options={AREA_TOOLS.map((tool) => {
            const command = resolve(`dental.tool.${tool}`, ui);
            // Every tool key carries its picture. The icon file is named after the tool, so adding a tool
            // adds `tool-<name>.svg` to src/ui/assets/icons and needs no change here.
            return { value: tool, label: t(command.label), icon: <Icon name={`tool-${tool}`} className="tool-icon" />, hint: command.hint, ...(command.shortcut ? { shortcut: command.shortcut } : {}) };
          })} />
        {gesture.brush && <RangeField layout="row" label="Brush size" ui="dental-brush-size" unit="{n} mm" hint="Radius of the surface brush" min={0.5} max={10} step={0.5} value={gesture.brush.radius}
          onChange={(radius) => send({ type: 'setDentalRadius', radius })} />}
        {gesture.edit && gesture.edit.kind !== 'add' && <SelectStyleSwitch gesture={gesture.edit} ui={ui} send={send} run={run} />}
        {gesture.edit && clickReach && (gesture.edit.kind === 'add' || gesture.edit.kind === 'pick') && <ClickReachField ui={ui} {...clickReach} />}
        {gesture.edit && ui.selection > 0 && <span className="edit-count">{t('{n} selected', { n: ui.selection })}</span>}
        {gesture.edit && ['edit.clearSelection', 'edit.deleteSelection'].map((id) => resolve(id as CommandId, ui)).filter((command) => command.visible).map((command) => <CommandButton key={command.id} command={command} run={run} />)}
        {/*
          NO "put it down" KEY HERE. The way out of a tool is Select, which is the first segment of the
          switch above and the thing Esc goes back to - so the key already has its visible twin, and the
          row keeps a control it would otherwise spend on an idea no drawing program has.
        */}
      </div>
      </Panel>
      {tuning && tuningLimits && <Panel title={t('Support area')} ui="dental-area-shape">
      <div className={`edit-row dental-tuning${tuningFixed ? ' is-fixed' : ''}`} role="group" aria-label={t('Aligner contact strip')}>
        <RangeField layout="row" label="Area width" ui="dental-area-width" unit="{n} mm" hint="Width of the support area along each edge"
          min={tuningLimits.stripWidthMinMm} max={tuningLimits.stripWidthMaxMm} step={0.1} value={tuning.stripWidthMm} disabled={tuningFixed}
          onChange={(stripWidthMm) => onTuningChange?.({ ...tuning, stripWidthMm })} />
        <RangeField layout="row" label="Area position" ui="dental-area-position" unit="{n} mm" hint="Higher moves the support area farther onto the outer surface; lower moves it toward and across the edge"
          min={tuningLimits.positionMinMm} max={tuningLimits.positionMaxMm} step={0.05} value={tuning.positionMm} disabled={tuningFixed}
          onChange={(positionMm) => onTuningChange?.({ ...tuning, positionMm })} />
        <RangeField layout="row" label="Support density" ui="dental-support-density" unit="{n}×" hint="Higher density places proposed tips closer together"
          min={tuningLimits.densityMin} max={tuningLimits.densityMax} step={0.1} value={tuning.density} disabled={tuningFixed}
          onChange={(density) => onTuningChange?.({ ...tuning, density })} />
      </div>
      {/*
        THE REASON, said where the dead controls were. Without it these three greyed out with no
        explanation, which is the same silence as leaving them live and inert - the operator cannot
        tell "not for this area" from "broken".
      */}
      {tuningFixed && <p className="edit-note" role="note" data-ui="dental-area-fixed">{t('These sizes shape a strip around a detected edge. This area is painted, so change it with Paint and Erase.')}</p>}
      </Panel>}
      {tuningBusy && <p className="edit-note" role="status">{t('Updating support area and tips…')}</p>}
      {tuningError && <p className="edit-note" role="alert">{t('Could not update the support strip. The previous area is still active.')}</p>}
      {gesture.notices.map((notice) => <p key={notice.kind} className="edit-note" role="alert">{noticeText(notice)}</p>)}
      {risks && risks.length > 0 && <>
        <p className="edit-note" role="note">{t('Blue spots are overhang low points outside the support area. Extend the area over them, or leave them to the aligner shape.')}</p>
        <ul className="problems dental-risks" aria-label={t('Low points outside the support area')}>
          {risks.map((risk) => <li key={risk.id}>
            <span className="problem-kind risk" aria-hidden="true" />
            <span className="problem-text">{t('Low point outside the support area')}</span>
            <button type="button" onClick={() => onShowRisk?.(risk)} {...hint('Frame the camera on this spot')}>{t('Show me')}</button>
          </li>)}
        </ul>
      </>}
      {/*
        THE ONE NUMBER THIS STEP IS ABOUT, read as a number. It used to sit in the middle of a sentence with
        two other thoughts - how to paint, and a caveat about the final build - where it could not be set in
        the app's figure face and could not be found at a glance. The sentence keeps the guidance; the count
        is a readout, the way Step 1 gives the print angle its own face.
      */}
      {/*
        ONE LINE FOR THE TOOL IN HAND (Fable + Codex review, 2026-11-27). This was one paragraph about painting
        whatever the tool was - "Drag on the model to paint" under Select. The tool's own hint is that line, already
        translated and already true for the tool; the build caveat stays as its own short note.
      */}
      {(AREA_TOOLS as readonly string[]).includes(ui.tool ?? '') && <p className="edit-note" role="note" data-ui="dental-tool-note">{t(resolve(`dental.tool.${ui.tool}` as CommandId, ui).hint)}</p>}
      <p className="edit-note" role="note">{t('The final build may leave out tips whose supports touch an unapproved face.')}</p>
      {!gesture.notices.some((notice) => notice.kind === 'no-area') && (previewStatus !== 'ready' || tipCount === 0) ? <p className="edit-note" role="status">{t(previewStatus === 'error'
        ? 'Could not preview safe support tips. Adjust the area or retry.'
        : previewStatus === 'ready' ? 'No safe support tips were found. Automatic placement is paused.'
          : 'Finding safe support tips…')}</p> : null}
      {areaExtra}

      {/*
        PUT IT BACK, as the same round key Step 1 uses rather than a full-width word, which read as a fifth
        action competing with Back and Next. It sits in its own row and NOT inside a widget: the Support
        area widget is only drawn when there is an area to shape, and the step that most needs a way back is
        the one with no area at all.
      */}
      {restore ? <div className="edit-row restore-row"><RestoreStepButton restore={restore} unique="restore-step-area" round /></div> : null}
      {/* A detour of Edit wears words, like Edit rim: Cancel and Done, never the step arrows. */}
      {ui.dentalEditing ? <div className="edit-row mode-nav">
        <CommandButton command={resolve('dental.back', ui)} run={run} uiName="area-cancel" />
        <CommandButton command={resolve('dental.generate', tuningBusy ? { ...ui, dentalPreviewReady: false } : ui)} run={run} uiName="area-done" />
      </div> : <div className="edit-row step-nav">
        <CommandButton command={resolve('dental.back', ui)} run={run} className="back-key back-key--arrow" labelHidden><Icon name="back" /></CommandButton>
        <CommandButton command={resolve('dental.generate', tuningBusy ? { ...ui, dentalPreviewReady: false } : ui)} run={run} className="next-key"><Icon name="next" /></CommandButton>
      </div>}
    </div>
  </>;
}
