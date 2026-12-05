// Copyright (c) Mixo Creative.

import type { Message } from '../i18n';
import type { DentalKind } from '@mixo-geocore/host/dental/dentalKind';
import type { AutoGenCard } from '../autoGen/useAutoGen';
import { autoGenSentence } from '../autoGen/autoGenText';
import { detectSentence, type DetectState } from './detectState';
import { ALIGNER_STEPS, type FlowStep } from '../dental/stepCount';

/**
 * WHERE A CARD STANDS, STAGE BY STAGE: the marks on a card (Rim, Angle, Area, Supports), each pass, warn,
 * fail or not-yet, with the reason in words when it is not a pass. Pure: no React, no strings of its own
 * beyond the keys it already shares with the old chip and the auto-gen line.
 *
 * Owner's suggestion, 2026-11-30, agreed by Fable and Codex (round 19, `docs/design.md`): the card used
 * to say where it stood in up to three voices - the orientation chip, the auto-gen line and the health
 * mark - and the operator had to read all three to know which step to open. The marks REPLACE the chip
 * and carry what the auto-gen line said once a run has ended; mesh health stays its own mark, because a
 * mesh is not a stage.
 *
 * LATER WORK IMPLIES EARLIER PASSED. A card with a support area had its angle accepted, and a card with
 * supports had its area; a stage the card has gone past is never shown as not-yet. Bad news from a run
 * (the print-angle check that held nothing) still overrides that - it is exactly the case where the
 * downstream work exists and the upstream answer is in doubt.
 *
 * RIM IS ITS OWN STAGE, BEFORE ANGLE (owner, 2026-12-02: "maybe the rim should be a seperate step than the
 * orientation? Is this logical?" - yes: the engine finds the rim, takes the pose from it, and cuts the area along it).
 * "No rim found" used to be a warn on ANGLE, sending the operator to the wrong problem; it is the Rim mark's now. Only
 * on the aligner pipeline (aligner, retainer): a denture's rim comes after its print angle, an Any model has none.
 */
export type Stage = FlowStep;
/** The marks in order: the aligner's steps themselves (`dental/stepCount.ts`), so the card and the flow count alike. */
export const STAGES: readonly Stage[] = ALIGNER_STEPS;
export type MarkState = 'pass' | 'warn' | 'fail' | 'none';
export interface StageMark {
  readonly state: MarkState;
  /** Why it is not a pass, in the words the old chip or auto-gen line used. Absent on pass and none. */
  readonly reason?: Message;
}
export type StageMarks = Readonly<Record<Stage, StageMark>>;

const NONE: StageMark = { state: 'none' };
const PASS: StageMark = { state: 'pass' };

export interface CardFacts {
  /** The batch's orientation answer for this card, or undefined when nothing has run. */
  readonly detected: DetectState | undefined;
  /** The answer was given for a type the card no longer has: it says nothing now. */
  readonly superseded: boolean;
  readonly kind: DentalKind;
  /** A type has been chosen. */
  readonly named: boolean;
  /** This sitting's auto-gen run for the card. */
  readonly autoGen: AutoGenCard | undefined;
  /** The unit carries an accepted support area. */
  readonly hasArea: boolean;
  /** The unit carries supports. */
  readonly built: boolean;
  /** The operator has looked at the auto-generated supports in the flow. */
  readonly reviewed: boolean;
  /** An "Any model" card (`PrintUnit.anyModel`, round 23): no type, no area - laid flat or not. */
  readonly anyModel?: 'any' | 'flat';
}

/**
 * The three marks, or `undefined` when the card has nothing to say yet (a quiet card shows no strip) or
 * while its own auto-gen run is queued or running (the picture says "Generating supports..." - one voice).
 */
export function stageMarks(card: CardFacts): StageMarks | undefined {
  /*
   * AN "ANY MODEL" CARD HAS TWO STAGES, NOT THREE (round 23): Angle is "laid on its largest flat face" and Supports is
   * whether it has them; there is no support AREA to stand for - it is supported anywhere it needs. Its Area mark is
   * always not-yet, and the card does not draw it. A model with supports counts as stood, as a dental one does.
   */
  if (card.anyModel) {
    const angle = card.anyModel === 'flat' || card.built ? PASS : NONE;
    const supports = card.built ? PASS : NONE;
    return angle.state === 'none' && supports.state === 'none' ? undefined : { rim: NONE, angle, area: NONE, supports };
  }
  const run = card.autoGen;
  if (run?.kind === 'queued' || run?.kind === 'running') return undefined;
  const said = run ? autoGenSentence(run) : undefined;

  const hasRim = card.kind !== 'denture';
  let rim = hasRim ? rimFromDetect(card) : NONE;
  let angle = angleFromDetect(card);
  let area: StageMark = card.hasArea ? PASS : NONE;
  let supports: StageMark = card.built ? PASS : NONE;
  if (hasRim && rim.state === 'none' && (angle.state !== 'none' || card.hasArea || card.built) && angle.state !== 'fail') rim = PASS;
  if (angle.state === 'none' && (card.hasArea || card.built)) angle = PASS;
  if (area.state === 'none' && card.built) area = PASS;

  if (run?.kind === 'done') {
    if (run.angleCheck !== undefined) angle = { state: 'warn', ...(said ? { reason: said } : {}) };
    if (card.built && !card.reviewed) supports = { state: 'warn', reason: { key: 'Supports built - review needed' } };
  }
  if (run?.kind === 'stopped') {
    const reason = said ? { reason: said } : {};
    switch (run.stop.because) {
      // No rim is the Rim mark's to say on the aligner pipeline; on a denture it stays the angle's, as before.
      case 'no-rim': if (hasRim) rim = { state: 'warn', ...reason }; else angle = { state: 'warn', ...reason }; break;
      case 'needs-attention': angle = { state: 'warn', ...reason }; break;
      case 'no-area': area = { state: 'warn', ...reason }; break;
      case 'no-tips': case 'missing': supports = { state: 'warn', ...reason }; break;
      case 'failed':
        if (run.stop.at === 'orient') angle = { state: 'fail', ...reason };
        else if (run.stop.at === 'area') area = { state: 'fail', ...reason };
        else supports = { state: 'fail', ...reason };
        break;
      default: break;
    }
  }
  if (rim.state === 'none' && angle.state === 'none' && area.state === 'none' && supports.state === 'none') return undefined;
  return { rim, angle, area, supports };
}

/** The rim's own answer from detection: found (it oriented, or it ran with a doubt about the pose) or not found. */
function rimFromDetect(card: CardFacts): StageMark {
  const { detected } = card;
  if (detected === undefined || card.superseded) return NONE;
  switch (detected.kind) {
    case 'no-rim': { const reason = detectSentence(detected, card.kind); return { state: 'warn', ...(reason ? { reason } : {}) }; }
    case 'oriented': case 'check': return PASS;
    // Waiting, running, or a check that could not run: nothing is known about the rim yet.
    default: return NONE;
  }
}

/**
 * A CARD WAITING FOR ITS FIRST PRESS SHOWS ONLY THAT PRESS (owner, 2026-12-02: "before auto-gen, should not show angle
 * area and supports tab because it distract user without good reasons. there should only be an auto gen button
 * highlighted"). True while Auto-gen may run on the card, nothing has run on it this sitting, and it carries no work -
 * then the marks hide and Auto-gen is the card's highlighted key. A card Auto-gen may NOT run on keeps its marks: they
 * are what says why.
 *
 * THE REASON LINE UNDER THE MARKS STILL SPEAKS - every one of them is a good reason. Before the first press the only
 * reasons are detection's: a doubt (warn), a failure, a missing rim, or the one PASS that says something - "Turned
 * upright after removing zero-area triangles" (round 33), which reports that the mesh itself was changed. Hiding that
 * pass was tried and walk `m14` caught it: the operator must hear that their file was altered, Auto-gen or not.
 */
export function awaitsFirstPress(card: { autoGenReady: boolean; ran: boolean; worked: boolean }): boolean {
  return card.autoGenReady && !card.ran && !card.worked;
}

function angleFromDetect(card: CardFacts): StageMark {
  const { detected } = card;
  if (detected === undefined || card.superseded) {
    // A denture is oriented by its own step and never batch-checked, so a named one is honestly "to do" - until it is
    // built, which needs that step done (UX sweep D3: a finished denture still said "Needs orienting").
    return card.named && card.kind === 'denture' && detected === undefined && !card.built
      ? { state: 'warn', reason: { key: 'Needs orienting' } } : NONE;
  }
  const reason = detectSentence(detected, card.kind);
  const why = reason ? { reason } : {};
  switch (detected.kind) {
    case 'waiting': case 'running': return NONE;
    // A pass that SAYS something: its mesh was cleaned before it would orient, and the line under the marks shows it.
    case 'oriented': return detected.cleaned ? { ...PASS, ...why } : PASS;
    // An unusable mesh is a fault nothing in the flow answers; every other doubt is answered by looking.
    case 'check': return { state: detected.doubts[0] === 'mesh' ? 'fail' : 'warn', ...why };
    // Not the angle's: the Rim mark says it (round 38). A denture is never batch-checked, so never lands here.
    case 'no-rim': return card.kind === 'denture' ? { state: 'warn', ...why } : NONE;
    case 'failed': return { state: 'fail', ...why };
  }
}
