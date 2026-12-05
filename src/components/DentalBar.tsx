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
import { DentalAlignerPrompt } from './DentalSteps';
import { OrientationBar, type DentalFreeControls } from './OrientationBar';
import { DentalSupportsStep, type DentalReview } from '../dental/supports/DentalSupportsStep';
import { DentalRimStep } from '../dental/rim/DentalRimStep';
import { DentalAreaStep } from '../dental/area/DentalAreaStep';
import { rimNowText } from '../dental/rim/rimStepText';
import { isRimStep } from '../dental/dentalPredicates';
import { Icon } from '../ui/Icon';
import type { DentalTiltState } from './useDentalFlow';
import type { AreaRisk } from '../dental/areaRisk';
import type { StepRestore } from './RestoreStepButton';
import { DentureReviewPanel, type DentureReviewInput } from '../denture/steps/supports/DentureReviewPanel';
import { kindText } from '../denture/kindText';
import { stepNumber, type FlowStep } from '../dental/stepCount';

/*
 * THE STEP'S TITLE IS ITS JOB, then where it sits: "Print angle · 1 / 3" (owner, 2026-11-21: "is 'STEP 1' still
 * relevant?"). The job names are the glossary's, already in every language; the count is digits, from the one list
 * of steps (`dental/stepCount.ts`): an aligner has four since round 38 - Rim first - and a denture two.
 */
function stepTitle(job: string, step: FlowStep, denture: boolean): string {
  const place = stepNumber(step, denture);
  return place ? `${t(job)} · ${place.at} / ${place.of}` : t(job);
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
        <strong>{stepTitle(words.title, 'angle', jobKindOf(gesture.profile) === 'denture')}</strong><span>{gesture.phase === 'ready' ? unitName : words.profileName}</span>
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
        {/*
          ONE MODE, TWO NAMES (round 38, Fable): in the forward flow it is an aligner's Step 1, "Rim · 1 / 4"; from Edit it
          is a detour that comes back there, "Edit rim" with no number; a denture's rim is an edit after its print angle.
        */}
        <strong>{ui.dentalEditing || ui.dentalKind === 'denture' ? t('Edit rim') : stepTitle('Rim', 'rim', false)}</strong><span>{unitName}</span>
        <b>{t(rimNowText({ ...ui, stepOne: isRimStep(ui) }))}</b>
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
        <strong>{ui.dentalEditing ? t('Editing') : stepTitle('Supports', 'supports', kind === 'denture')}</strong><span>{unitName}</span>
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
        <strong>{ui.dentalEditing ? t('Edit support area') : stepTitle('Support area', 'area', false)}</strong><span>{unitName}</span>
        <b>{ui.dentalEditing ? t('Paint or erase where supports may grow. Done builds the supports again; Cancel leaves the area as it was.')
          : gesture.notices.some((notice) => notice.kind === 'no-area') ? t('No support area was detected. Mark it, then press Next.') : t('Support area is marked. Press Next, or paint to adjust.')}</b>
      </div>
    </div>
    <DentalAreaStep gesture={gesture} ui={ui} tipCount={tipCount} previewStatus={previewStatus} tuning={tuning} tuningLimits={tuningLimits}
      tuningBusy={tuningBusy} tuningError={tuningError} tuningFixed={tuningFixed} onTuningChange={onTuningChange} clickReach={clickReach}
      risks={risks} onShowRisk={onShowRisk} areaExtra={areaExtra} restore={restore} send={send} run={run} />
  </>;
}
