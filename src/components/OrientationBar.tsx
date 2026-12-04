import type { ReactNode } from 'react';
import { resolve, type CommandId, type UiState } from '@mixo-geocore/editing/commands';
import type { SessionEvent } from '@mixo-geocore/editing/session';
import { profileById, profilesWithoutOpening } from '@mixo-geocore/host/dental/alignerProfiles';
import { t, type Lang } from '../i18n';
import { kindText } from '../denture/kindText';
import type { DentalNotice } from '../dental/dentalSession';
import { CommandButton } from './CommandButton';
import { PrintAngleField, noticeText, tiltNote } from './DentalSteps';
import { Progress } from '../progress/Progress';
import { Icon } from '../ui/Icon';
import type { DentalTiltState } from './useDentalFlow';
import type { StepRestore } from './RestoreStepButton';
import { ConfirmModal } from './ConfirmModal';

/**
 * Step 1's Free transform controls, as DentalBar passes them (PD.11 S6). `on`: the rotation-only
 * gizmo shows and only Auto orient and Back | Next remain; `asking`: the confirm prompt is open;
 * `autoOrient` restores the stored automatic pose and leaves Free transform.
 */
export interface DentalFreeControls {
  on: boolean;
  asking: boolean;
  ask: () => void;
  confirm: () => void;
  cancel: () => void;
  autoOrient: () => void;
}

/**
 * Step 1's edit bar once the aligner is oriented (PD.11): a narrow column, top to bottom: Auto
 * orientation, the print-angle range and dial, Free transform, the notices with their type-mismatch
 * choice, and Back | Next as one full-width row. Exit lives in the nav bar. `tilt` and `onTilt` are
 * the live print-angle search and its turn-the-model callback. `free` is absent outside Free transform.
 * `children` (a job's own lines, e.g. the denture's live tip legend) sit under the dial, hidden in Free transform.
 */
export function OrientationBar({ notices, profile, lang, ui, send, run, tilt, onTilt, free, restore, children }: {
  notices: readonly DentalNotice[];
  profile: string | undefined;
  lang: Lang;
  ui: UiState;
  send: (event: SessionEvent) => void;
  run: (id: CommandId) => void;
  tilt?: DentalTiltState | undefined;
  onTilt?: (index: number) => void;
  free?: DentalFreeControls;
  restore?: StepRestore | undefined;
  children?: ReactNode;
}) {
  const current = profileById(profile);
  const alternatives = profilesWithoutOpening();
  const freeOn = free?.on === true;
  const asking = free?.asking === true;
  // Auto orient in Free transform restores the stored automatic pose; otherwise it is the command.
  const autoRun = freeOn && free ? () => free.autoOrient() : run;
  const note = freeOn || asking ? undefined : tilt ? tiltNote(tilt) : undefined;
  return <>
    <div className="edit-bar edit-bar--orient">

    {asking && free ? <ConfirmModal label={t('Free transform')} onCancel={() => free.cancel()}>
      <p className="confirm-modal-question">{t('You will orient it yourself. Continue?')}</p>
      <div className="confirm-modal-row">
        <button type="button" onClick={() => free.cancel()}>{t('Cancel')}</button>
        <button type="button" className="primary" onClick={() => free.confirm()}>{t('Continue')}</button>
      </div>
    </ConfirmModal> : null}
    {freeOn || asking ? null : <>
      {tilt && profile ? <div className="orient-row">
        <PrintAngleField tilt={tilt} profile={profile} onChoose={(index) => onTilt?.(index)} restore={restore} />
      </div> : null}
      {children ? <div className="orient-row orient-extra" data-ui="orient-extra">{children}</div> : null}
      <div className="orient-row">
        <CommandButton command={resolve('dental.useDetected', ui)} run={autoRun} className="orient-auto"><Icon name="orient" /></CommandButton>
      </div>
      {/*
        THE WAY BACK INTO RIM DEFINE MODE, shown only to an aligner that has no detected orientation -
        which is exactly the state that used to have no way on at all. It sits under Use detected
        because the two answer the same question from opposite ends: take what the detector found, or
        draw what it could not find.
      */}
      {resolve('dental.rim.enter', ui).visible ? <div className="orient-row">
        <CommandButton command={resolve('dental.rim.enter', ui)} run={run} />
      </div> : null}
      {/* A denture's case flip (C2): turn the detector's front / teeth side round for this scan. */}
      {resolve('dental.denture.flipFront', ui).visible ? <div className="orient-row">
        <CommandButton command={resolve('dental.denture.flipFront', ui)} run={run} />
        <CommandButton command={resolve('dental.denture.flipTeeth', ui)} run={run} />
      </div> : null}
      <div className="orient-row orient-free">
        <button type="button" className="orient-free-btn" onClick={() => free?.ask()}>{t('Free transform')}</button>
      </div>
    </>}
    {freeOn ? null : notices.map((notice) => <div key={notice.kind} className="dental-notice">
      <p className="edit-note" role="alert">{noticeText(notice)}</p>
      {/*
        * u7. The way out of a WRONG type and the way out of NO orientation are the same way out - another type -
        * so both notices offer it. A failure used to offer nothing at all, which left the one reader who had
        * actually picked the wrong type with no way to say so.
        *
        * The one profile the engine embeds insists on a central opening, so `profilesWithoutOpening()` is empty
        * today and there is nothing to switch TO. An empty row would answer nothing, so the row says WHY instead:
        * a reader wondering whether they picked the wrong type learns that there is only one. The buttons come
        * back on their own the day the engine embeds a second profile (its files are in the Rust core, not here).
        */}
      {notice.kind === 'mismatch' || notice.kind === 'failed' ? <div className="edit-row orient-notice-ways" data-ui={`orient-ways-${notice.kind}`}>
        {alternatives.length > 0
          ? alternatives.map((entry) => <button key={entry.id} type="button" data-ui={`orient-switch-${entry.id}`}
            onClick={() => send({ type: 'switchDentalProfile', id: entry.id })}>{t('Switch to {name}', { name: entry.name[lang] })}</button>)
          : <p className="help" data-ui="orient-only-type">{t(kindText('{name} is the only aligner type so far.', ui.dentalKind), { name: current ? current.name[lang] : '' })}</p>}
        {notice.kind === 'mismatch' ? <button type="button" data-ui="orient-keep-type"
          onClick={() => send({ type: 'dismissDentalNotice', kind: 'mismatch' })}>{t('Keep {name}', { name: current ? current.name[lang] : '' })}</button> : null}
      </div> : null}
    </div>)}
    {freeOn && free ? <div className="orient-row">
      <CommandButton command={resolve('dental.useDetected', ui)} run={autoRun} className="orient-auto"><Icon name="orient" /></CommandButton>
    </div> : null}
    <div className="orient-row orient-nav step-nav">
      <CommandButton command={resolve('dental.back', ui)} run={run} className="back-key back-key--arrow" labelHidden><Icon name="back" /></CommandButton>
      <CommandButton command={resolve('dental.next', ui)} run={run} className="next-key"><Icon name="next" /></CommandButton>
    </div>
    </div>
    {/* How the angle stands is read ON THE SCENE, under the model it is about, not in the column of keys. */}
    {note ? <p className="scene-note" role="note" data-ui="orient-note">{note}</p> : null}
    {/* The scan counts the tilts it has done, so this one shows a TRUE percentage. */}
    {!freeOn && !asking && tilt?.status === 'scanning' && tilt.total > 0
      ? <Progress type="step" label={t('Scanning print angles')} fraction={tilt.done / tilt.total} />
      : null}
  </>;
}
