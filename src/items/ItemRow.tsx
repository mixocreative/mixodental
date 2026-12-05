import { t, translateMessage } from '../i18n';
import { Icon } from '../ui/Icon';
import type { PrintUnit } from '../state/project';
import { detectSentence, type DetectState } from './detectState';
import { autoGenSentence } from '../autoGen/autoGenText';
import type { AutoGenCard } from '../autoGen/useAutoGen';
import { AUTOGEN_STEPS } from '../autoGen/pipeline';
import { STAGES, awaitsFirstPress, stageMarks, type MarkState, type Stage } from './stageMarks';

/** A mark's one word, its icon, and its state in words for a screen reader (shape first, colour second - round 19). */
const STAGE_LABEL: Record<Stage, string> = { rim: 'Rim', angle: 'Angle', area: 'Area', supports: 'Supports' };
const STATE_ICON: Record<Exclude<MarkState, 'none'>, string> = { pass: 'check', warn: 'warning', fail: 'cross' };
const STATE_WORD: Record<MarkState, string> = { pass: 'Passed', warn: 'Needs a look', fail: 'Failed', none: 'Not yet' };
import { kindOfProfile } from '@mixo-geocore/host/dental/dentalKind';
import { sizeSummary, triangleSummary } from './itemSummary';
import { verdictOfDiagnosis } from './rowState';
import { rowSentence } from './rowText';
import type { ThumbCache } from './thumbnail';
import type { TriangleMesh } from '@mixo-geocore/host/core/analysis/types';
import { formatBytes } from './deckBudget';
import { PurposeSelect } from '../components/PurposeSelect';
import { ANY_MODEL } from '../components/purposes';
import { CardShot } from './CardShot';
import { ANY_RUN_STEPS } from '../anyModel/layFlat';
import type { Lang } from '../i18n';
import { DENTAL_LABEL_MAX, DEFAULT_DENTAL_LABEL, filterDentalLabel } from '@mixo-geocore/host/dental/label';
import { resolveSettings } from '@mixo-geocore/host/supports/unitSupports';
import { kindText } from '../denture/kindText';

/**
 * ONE MODEL'S ROW: its picture, its name, its size, and the two independent answers about it.
 *
 * The row works out its own sentences rather than being handed them. A row is the thing that knows
 * what a row says, so `ItemsPage` is left as layout and the two can be read apart — which was the
 * point of lifting this out of the page.
 *
 * THE TWO ANSWERS ARE KEPT APART, and `src/items/README.md` says why at length: `verdict` is whether
 * the MESH is sound (from the import diagnosis), `detect` is which way UP it is (from the batch).
 * A trimmed arch is a healthy mesh with no rim, so one can be fine while the other has nothing to
 * offer; collapsing them would have to pick which of the two facts to drop.
 *
 * Every part is named for the UNIT, never for the row's position: `items-row-3` would re-point every
 * later row the moment one is removed.
 */
export function ItemRow({ unit, supports, done, reviewed = false, willOpen, detected, thumbnails, purpose, onPurpose, lang, live, onLive, onRelease, onSelect, onOpen, onRemove, onRetry, autoGen, autoGenReady, heldWords, onAutoGen, onCancelAutoGen, onStage, onExport, exporting, onSettings, onAnyModel, onAnyAutoGen, onAnyOpen, anyRun, onCancelAny, onLabel, onEnlarge, saveState, exported = false }: {
  unit: PrintUnit;
  /** Its held support build, drawn on its picture once generated (owner, 2026-11-30). */
  supports?: TriangleMesh;
  /**
   * WHAT THIS CARD IS: its own answer, absent until somebody gives one.
   *
   * It is PER FILE, and this comment used to say the opposite - *"one press sets the case, a row
   * can be re-answered"* - which was the ruling for about six hours before the owner saw it on
   * screen: *"each file has a category and type, but it ask me what i am making for all files,
   * which is wrong."* An upper aligner, a lower aligner and a denture base arrive in one drop, so a
   * case-level answer is wrong for part of every mixed drop. `Set all` is the convenience that
   * keeps a stage case of thirty same-kind models to one press; it is not the question.
   */
  purpose: string | undefined;
  /** Re-answer this one row. The caller re-runs its detection under the new answer. */
  onPurpose: (profile: string) => void;
  lang: Lang;
  /** Already through the flow: the row dims rather than disappearing. */
  done: boolean;
  /** The operator went through this file's steps (it is in the finished list) - not merely given supports by Auto-gen. */
  reviewed?: boolean;
  /** Try this row's detection again; shown only on a row whose detection failed. */
  onRetry: () => void;
  /**
   * This is the row the footer's Start will open. It was `onRail` - the row the tool rail acted on -
   * until the rail was removed from the deck (owner, 2026-11-18). The highlight outlived it because
   * what it marks was never really about the rail: on a case of thirty, the one row a press is about
   * has to be visible from across the room.
   */
  willOpen: boolean;
  detected: DetectState | undefined;
  thumbnails: ThumbCache;
  /**
   * This is the card whose picture is LIVE. One model at a time has the deck's renderer, and the
   * page decides which, so a card can ask but never take it.
   */
  live: boolean;
  onLive: () => void;
  onRelease: () => void;
  onSelect: () => void;
  /**
   * OPEN THIS MODEL IN THE FLOW, at Step 1. The owner's card spec, 2026-11-18: *"each item has an
   * auto gen button and edit button that goes to step1"*.
   *
   * A card is a thing you act ON, so the action belongs on it. The footer's Start key still exists
   * and still opens whichever row is marked - that is the "carry on where I was" key, read from
   * across the room. This is the "that one, now" key, and a worklist needs both.
   */
  onOpen: () => void;
  onRemove: () => void;
  /** The file has work no Save project holds: never saved (`new`) or changed since (`changed`). */
  saveState?: 'new' | 'changed' | undefined;
  /** Written to an STL file and not changed since: a quieter chip that never stands in for "Not saved". */
  exported?: boolean;
  /** This card's auto-gen run, or `undefined` for a card that has never been in the queue. */
  autoGen: AutoGenCard | undefined;
  /**
   * Auto-gen may run on this card. The owner's ruling 4: the key appears only on a card that can use
   * it - ABSENT, not greyed - so there is nothing to explain and nothing dead to press.
   */
  autoGenReady: boolean;
  /** The operator's own work Auto-gen will not run over, said in its place: the key is absent for a reason (D5, D6). */
  heldWords?: string;
  onAutoGen: () => void;
  /** Stop this card's run, queued or running, and put the card back as it was (`useAutoGen.cancelCard`). */
  onCancelAutoGen: () => void;
  /** "Any model" chosen on this card (round 23). */
  onAnyModel: () => void;
  /** This Any model card's Auto-gen: lay flat, then supports anywhere. */
  onAnyAutoGen: () => void;
  /** This Any model card's Adjust: the plain editor. */
  onAnyOpen: () => void;
  /** An Any model card's Auto-gen while it runs: its step, 0 laying flat, 1 placing (`ANY_RUN_STEPS` in all). */
  anyRun?: number | undefined;
  /** Stop that run: the card goes back to how it was before the press, except a turn already made (one Undo). */
  onCancelAny: () => void;
  /** The ID label typed on the card, filtered to what the raft can emboss (`filterDentalLabel`). */
  onLabel: (text: string) => void;
  /** Open this card's Support settings window (round 20). */
  onSettings: () => void;
  /** Write this card's model and supports to one STL file. */
  onExport: () => void;
  /** An export is being written somewhere: this key waits rather than queue a second. */
  exporting: boolean;
  /** A stage mark was pressed: open that stage (`stageDoor.ts` decides how). */
  onStage: (stage: Stage) => void;
  /** Show this model on its own, full size. A look, never an editor (owner's ruling 7). */
  onEnlarge: () => void;
}) {
  // No verdict means the unit never went through the import worker, or predates the verdict. The row
  // then shows its size and says nothing about health, which is the honest gap.
  /*
   * A SOUND MESH SAYS NOTHING, which is the same rule the "Waiting its turn…" lines already follow
   * and for the same reason: twenty-four rows reading "Ready to print." is how little is wrong said
   * twenty-four times, and the footer's tally already counts the ones that are not. The row is a
   * line in a worklist, so it earns its height only when it has something to report.
   *
   * The two answers are still KEPT APART (`src/items/README.md`): this drops a benign verdict, never
   * the detect line beside it, and a verdict that needs a look is shown in full.
   */
  const health = unit.diagnosis ? verdictOfDiagnosis(unit.diagnosis) : undefined;
  const verdict = health && health.state !== 'clean' ? rowSentence(health) : undefined;
  /*
   * A DETECT SENTENCE CAN GO OUT OF DATE, and two of them are INSTRUCTIONS. "No rim found. Draw one
   * to continue." and the failure line come from the batch's map, which is never written again - so a
   * row whose rim the operator had since drawn by hand still told them to draw it, while the rail
   * beside it (which reads the unit) said the rim was there. Two surfaces on one row, disagreeing,
   * and the instruction was the wrong one of the two.
   *
   * Only those two are superseded. "Already upright." stays true however far the row has progressed.
   */
  const settled = unit.rimDraft?.closed === true || unit.dental !== undefined || unit.denture !== undefined;
  /*
   * A DOUBT THE OPERATOR HAS ALREADY ANSWERED is stale, exactly as a missing rim is once one is
   * drawn: they went in, looked at the orientation and accepted an area, so the row must stop
   * telling them to go and look. A MESH doubt is not answered that way - nothing in the flow closes
   * a mesh - so it stands until the file itself is replaced.
   */
  const stale = detected?.kind === 'no-rim' || detected?.kind === 'failed'
    || (detected?.kind === 'check' && detected.doubts[0] !== 'mesh');
  const superseded = settled && stale;
  /*
   * NO STATE AT ALL IS NOT "WAITING ITS TURN", and this defaulted to saying it was.
   *
   * That default was true while the deck only ever opened with a purpose already chosen: every row
   * was queued in the same tick the page mounted, so an absent state meant "queued, about to be
   * written". Since the deck took over the purpose question (2026-11-18) it opens with NOTHING
   * queued and nothing queueable - the detector needs the answer - so every row claimed to be
   * waiting in a queue that did not exist. The question above is what the operator is waiting on,
   * and the screen already says so; the row's job here is to be quiet about a check that has not
   * been asked for.
   */
  const kind = kindOfProfile(purpose) ?? 'aligner';
  const found = superseded || detected === undefined ? undefined : detectSentence(detected, kind);
  /**
   * What the row SHOWS; `found` is what it says under the pointer.
   *
   * A DENTURE NAMED BUT NOT CHECKED still says something. The batch is the aligner's detector and
   * skips dentures on purpose (`useBatchDetect`), so such a row has no detect state at all - and a
   * named row that says nothing is indistinguishable from one nobody has named. It is oriented by
   * its own step when opened, so "needs orienting" is exactly true.
   */
  // An Any model card's own Auto-gen (lay flat, then place) locks the card the same way (round 29, Fable B).
  const generating = autoGen?.kind === 'running' || autoGen?.kind === 'queued' || anyRun !== undefined;
  /** How far the run is, by finished engine steps; undefined while queued or before its first step. */
  const runFraction = anyRun !== undefined ? anyRun / ANY_RUN_STEPS
    : autoGen?.kind === 'running' && autoGen.step !== undefined ? autoGen.step / AUTOGEN_STEPS : undefined;
  /*
   * NO CHIP WHILE THIS CARD'S OWN RUN IS GOING. The picture already says "Generating supports...", and the
   * chip beside it said "Ready" - the ORIENTATION's verdict, true and beside the point, read as the
   * opposite of the picture (app UX review 2026-11-21, finding 7, walk shot m11). One voice per card:
   * the run speaks until it ends, then the chip comes back.
   */
  // SUPPORTS BUILT BY AUTO-GEN ARE NOT A FINISHED FILE (Fable + Codex review, 2026-11-27): the card used to keep the
  // orientation's "Ready" while its supports still waited for the operator's look, and the footer counted it as left.
  const awaitingReview = autoGen?.kind === 'done' && !reviewed;
  /*
   * TROUBLE MUST NOT LOOK LIKE SUCCESS. Every detect line rendered in the same muted grey, so
   * "Already upright." and "Could not check the orientation." were indistinguishable at a glance -
   * with eight rows the operator had to read all eight. Two tones, because the two states are not the
   * same thing: a rim that was not found needs the operator (a job, not an error), and a check that
   * could not run is a fault.
   */
  /*
   * A mesh doubt reads as a FAULT, because nothing the operator does in the flow answers it; every
   * other doubt reads as a job, because opening the model answers it.
   */
  // The tone now follows the stage that speaks (`reasonMark` below): a fail is a fault, a warn is a job.
  const toneOf = (state: MarkState | undefined) => state === 'fail' ? ' detect--bad' : state === 'warn' ? ' detect--todo' : '';
  const shot = thumbnails.get(unit.id)?.url;
  /*
   * A CARD WITH ITS SUPPORTS OPENS AT STEP 3, which is owner's ruling 2 and not a convenience: Step
   * 1 is the orient step, and entering a re-orient DELETES the supports already built. Opening a
   * generated card the ordinary way would destroy exactly the work the operator pressed Open to see.
   * The caller sends the session there (`App.tsx`); the key's job is to say where it goes.
   */
  /*
   * ANY ACCEPTED POLICY COUNTS, not only a two-contour one. A card whose area was PAINTED carries a
   * `legacy` policy (`src/dental/manualArea.ts`), so testing for `two-contour` sent it through the
   * Step 1 door - the one that re-orients and deletes its supports.
   *
   * Step 3 now has a panel for such a card: `reviewStructure` in `App.tsx` was widened in the same
   * breath, because until it was, this door opened onto a step with a badge and no tools.
   */
  // An Any model card is built by its supports alone: it has no dental area to need (round 23). A denture keeps its
  // Step 1 result in `denture`, never `dental`, and read as unbuilt without it (UX sweep D3).
  const built = unit.supports !== undefined && (unit.dental !== undefined || unit.denture !== undefined || unit.anyModel !== undefined);
  // Remove asks on a file with dental work (App.tsx `hasDentalWork`), and its tooltip says so (Fable, P5a).
  const worked = Boolean(unit.supports || unit.dental || unit.denture || unit.dentureRim);
  /*
   * A DONE LINE MUST NOT OUTLIVE THE SUPPORTS IT DESCRIBES. Nothing expires this sitting's card
   * record, so auto-gen a model, open it, go Back to Step 1 - which re-orients and deletes the
   * supports - and the deck still said "94 supports placed" over a model with none. The unit is the
   * only honest source for whether supports exist; the card record is only how they got there.
   */
  const outlived = autoGen?.kind === 'done' && unit.supports === undefined;
  const autoGenSaid = autoGen && !outlived ? autoGenSentence(autoGen) : undefined;
  /** Where the card stands, stage by stage (`stageMarks.ts`); undefined on a quiet card and during its own run. */
  const marks = stageMarks({
    detected, superseded, kind, named: purpose !== undefined, autoGen: outlived ? undefined : autoGen,
    hasArea: unit.dental !== undefined, built, reviewed, ...(unit.anyModel ? { anyModel: unit.anyModel } : {}),
  });
  /** The first stage that needs the operator, whose reason is said in words under the marks. */
  const reasonMark = marks ? STAGES.map((stage) => marks[stage]).find((mark) => mark.reason !== undefined) : undefined;
  /*
   * BEFORE ITS FIRST PRESS THE CARD SHOWS ONE THING TO DO (owner, 2026-12-02; `awaitsFirstPress`): no Angle / Area /
   * Supports marks, and Auto-gen as the card's highlighted key - but the reason line still speaks (the comment on
   * `awaitsFirstPress` says why). An Any model card asks the same of its own Auto-gen.
   */
  const firstPress = unit.anyModel
    ? awaitsFirstPress({ autoGenReady: true, ran: anyRun !== undefined, worked: unit.supports !== undefined })
    : awaitsFirstPress({ autoGenReady, ran: autoGen !== undefined, worked });

  return <li
    /*
      A CARD WAITING FOR ITS REVIEW IS NOT FADED (owner, 2026-11-30: "after autogen, it's just grey out and nothing
      happens"). `done` counts any card with supports, so an auto-generated card dimmed to half opacity at the very
      moment its line said "review needed" - the one card that needed the operator looked switched off.
    */
    /* An Any model card has no dental "finished" step to mark it done, so it is never faded either (round 23). */
    className={`items-row${done && !awaitingReview && !unit.anyModel ? ' items-row--done' : ''}${willOpen ? ' items-row--next' : ''}`}
    data-ui={`items-row-${unit.id}`}
    onClick={onSelect}
  >
    {/*
      BUSY IS DRAWN FROM THE ROW'S OWN STATE, so one card can be working while the rest sit still -
      which is exactly what a serial queue looks like and is the honest picture of it.
    */}
    <CardShot unit={unit} supports={supports} shot={shot} live={live} onLive={onLive} onRelease={onRelease}
      busy={detected?.kind === 'running' ? { label: translateMessage({ key: 'Checking…' }) }
        : generating ? {
          label: runFraction === undefined ? translateMessage(autoGenSaid ?? { key: 'Generating supports…' })
            : translateMessage({ key: 'Generating supports… {percent}%', vars: { percent: Math.round(runFraction * 100) } }),
          ...(runFraction === undefined ? {} : { fraction: runFraction }),
          onCancel: anyRun !== undefined ? onCancelAny : onCancelAutoGen,
        } : undefined} />
    {/*
      ENLARGE IS A MAGNIFIER ON THE PICTURE'S CORNER (owner, 2026-11-30), not a word among the keys.
      It is a SIBLING of the picture placed in the same grid cell, never a child of it: `CardShot`
      takes pointer capture on press to turn the model, so a key inside it would start a drag
      instead of opening anything. The corner keeps it out of the model's middle, where drags start.
    */}
    {generating ? null : <button type="button" className="row-enlarge" data-ui={`items-enlarge-${unit.id}`}
      aria-label={t('Enlarge')} title={t('Look at this model on its own, full size.')}
      onClick={(event) => { event.stopPropagation(); onEnlarge(); }}><Icon name="zoom" /></button>}
    {/*
      THE NAME. It was deleted by accident when the shot became `CardShot` - the edit that replaced
      the picture took the span after it as well - and for an hour the deck identified every
      imported file only by an `aria-label`, while a REFUSED file still named itself. A review
      caught it; three walk checks read `.items-row .name` and would have caught it next.
      `title` carries the whole name, because the card clips it.
    */}
    <span className="name" title={unit.name}>{unit.name}</span>
    {/*
      THE SIZE FIRST, because that is what a technician checks. Owner, 2026-11-18: *"instead of
      triangles, show dimensions and file size"*. The triangle count is a MACHINE fact - it decides
      what the case costs to hold and generate, which the deck's own budget line now says once for
      the whole case - so it moves to where a curious reader finds it rather than taking the line
      every card spends on telling a lab something about its model.

      THE FILE SIZE IS THE FILE'S, not the mesh's cost in memory - an 18.7 MB STL is ~6.4 MiB once
      welded. They are different facts: this is the one a lab recognises off a folder listing, and
      the deck's budget line says the other once for the whole case. It is absent rather than
      guessed on a unit from a project saved before `bytes` existed.
    */}
    <span className="preview" data-ui={`items-preview-${unit.id}`}
      title={translateMessage(triangleSummary(unit.source))}>
      {translateMessage(sizeSummary(unit.source))}
      {unit.file === undefined ? null : <> {'·'} {formatBytes(unit.file.bytes)}</>}
    </span>
    {/*
      HEALTH AS A MARK, NOT A SENTENCE. A sound mesh shows nothing at all; one worth a look shows a
      warning glyph carrying the full sentence under the pointer. It stays SEPARATE from the chip
      beside it - the two are independent answers (`src/items/README.md`), and a trimmed arch is a
      healthy mesh with no rim, so one can be fine while the other has something to say.
    */}
    <span className="verdict" data-ui={`items-verdict-${unit.id}`} title={verdict ? translateMessage(verdict) : undefined}>
      {verdict ? <Icon name="warning" className="verdict-mark" /> : null}
    </span>
    {/*
      REMOVE IS A BIN IN THE CARD'S TOP-RIGHT CORNER, on the name's line (owner, 2026-11-30: the keys "should be well
      aligned"). Two worded keys and a bin do not fit one 208px card, and a bin alone on a second row was the ragged
      foot the owner objected to. Away from the keys, a press at speed on Adjust cannot land on it.
      Not while it generates: Cancel on the picture is the one way to act on a card mid-run.
    */}
    {generating ? null : <button type="button" className="danger remove" data-ui={`items-remove-${unit.id}`}
      title={t(worked ? 'Remove its supports, or take the file off the list.' : 'Take this file off the list.')}
      aria-label={t('Remove')}
      onClick={(event) => { event.stopPropagation(); onRemove(); }}><Icon name="trash" /></button>}
    {/*
      A ROW THAT IS ONLY WAITING SAYS NOTHING, because the footer now says it once for the whole
      case. The aggregate line was added beside these rather than in place of them, so a case of
      twenty-four still read "Checking 3 of 24" over one "Checking…" and twenty-three "Waiting its
      turn…" - which is the noise the aggregate was for. `running` stays: that one names the row
      the robot is actually on, which the ordinal cannot.
    */}
    {/*
      THE CHIP, WITH THE SENTENCE UNDER THE POINTER. The sentence is still the thing that teaches -
      "No rim found. Open it and use Edit rim." - and it is still what the rail says in full for the row
      being worked on. On a line in a list of thirty it is two words.
    */}
    {/*
      THE STAGE MARKS REPLACE THE CHIP (owner's suggestion, Fable + Codex round 19, 2026-11-30): Angle, Area,
      Supports, each a check, a triangle, a cross or a dash, each a door into its step (`stageDoor.ts` says where,
      and why a built card's Angle goes through Edit's confirm). The reason appears in words only for a stage that
      needs the operator. The span keeps its `items-detect-` name: the walk reads a card's status by it.
    */}
    <span className={`detect${toneOf(reasonMark?.state)}`} data-ui={`items-detect-${unit.id}`}
      title={found ? translateMessage(found) : undefined}>
      {/*
        ONE JOINED BUTTON GROUP (owner, 2026-12-02: "the three stages are not obvious as button group"): each mark is a
        door into its step, so they wear the app's segmented look - a hairline round the group, dividers, a hover fill.
        Rim only on the aligner pipeline; an Any model card has neither Rim nor Area (round 38, round 23).
      */}
      {marks && !firstPress ? <span className="stages" role="group" aria-label={t('Steps')}>{STAGES.filter((stage) => !(unit.anyModel && (stage === 'area' || stage === 'rim')) && !(kind === 'denture' && stage === 'rim')).map((stage) => {
        const mark = marks[stage];
        const label = t(STAGE_LABEL[stage]);
        /*
         * THE COUNT RIDES IN THE TOOLTIP, NOT THE LABEL. Round 19 put "94 supports" in the mark itself on Fable's
         * condition that it fit; measured on a 208px card it did not - the third mark was clipped to "94 suppor" in
         * English and would be worse in Japanese - so the label stays one word and the count is in its name.
         */
        const count = stage === 'supports' && built && autoGen?.kind === 'done' && !outlived
          ? translateMessage({ key: '{n} supports', vars: { n: autoGen.tips } }) : undefined;
        const spoken = `${count ?? label}: ${t(STATE_WORD[mark.state])}`;
        return <button key={stage} type="button" className={`stage stage--${mark.state}`}
          data-ui={`items-stage-${stage}-${unit.id}`} disabled={mark.state === 'none' || generating}
          aria-label={spoken}
          title={mark.reason ? `${count ? `${count} - ` : ''}${translateMessage(mark.reason)}` : spoken}
          onClick={(event) => { event.stopPropagation(); onStage(stage); }}>
          {mark.state === 'none' ? <span className="stage-dash" aria-hidden="true">–</span>
            : <Icon name={STATE_ICON[mark.state]} className="stage-icon" />}
          <span className="stage-label">{label}</span>
        </button>;
      })}</span> : null}
      {reasonMark ? <span className={`stage-reason stage-reason--${reasonMark.state}`}
        {...(autoGen?.kind === 'stopped' ? { 'data-ui': `items-autogen-state-${unit.id}` } : {})}>
        {translateMessage(reasonMark.reason!)}</span> : null}
      {/*
        NOT SAVED (Fable's ruling P5b, 2026-11-29): a file with work that no Save project holds as it is. Inside the
        status span, not a cell of its own - the card's grid has already wrapped once. No chip on a file with no work,
        and no "Saved" chip: silence is the saved state.
      */}
      {saveState ? <span className="unsaved-chip" data-ui={`items-unsaved-${unit.id}`}
        title={t(saveState === 'new' ? 'Not in a saved project yet.' : 'Changed since the last Save project.')}>{t('Not saved')}</span> : null}
      {exported ? <span className="unsaved-chip unsaved-chip--quiet" data-ui={`items-exported-${unit.id}`}
        title={t('Written to an STL file, and not changed since.')}>{t('STL exported')}</span> : null}
    </span>
    {/*
      REMOVE MUST NOT ALSO SELECT. This button sits inside the row's own `onClick`, so without
      `stopPropagation` a press removed the unit and then dispatched a selection for the id that had
      just gone - leaving the scene's active unit pointing at nothing, which switches a live dental
      session off (`editing/session.ts` reads `event.id` to decide the mode). The reducer now guards
      the same invariant, so this is the local half of a fix that is made in two places on purpose.
    */}
    {/*
      A FAILED ROW GETS THE WAY BACK IT NEVER HAD. `useBatchDetect` only ever grew its started set,
      so a row whose orientation check failed was never queued again - and the row's own line named
      no next action, which is the rule `src/deck/README.md` holds every greyed or stuck control to.
      Only on `failed`: `no-rim` is not a failure, it is the ordinary answer for a trimmed arch and
      its line already says to draw one.
    */}
    {/*
      THE CARD'S OWN ANSWER, and it is the question rather than a correction of one: nothing above
      asks it any more. It is the same list the entry screen's big keys draw
      (`components/purposes.ts`), so a new category or type lands in one file.

      ALWAYS DRAWN, INCLUDING ON A CARD NOBODY HAS NAMED YET - which is the card that most needs it.
      It was briefly gated on an answer already existing, a leftover from the case-level question,
      and that gate hid the control from exactly the cards it is for. `PurposeSelect` draws a
      readable "Choose…" while there is no answer and the category's picture once there is - never
      a picture standing for "no answer", which is the silent-default defect this screen exists to
      remove and which its own first fix rebuilt in miniature.

      Changing it re-runs this card's detection, because the answer is what the detector is given:
      `useBatchDetect` queues each card with the profile it was queued under.

      No `onAnyModel`: "not dental at all" is an answer about the whole drop, not about one file
      inside it, and it is offered where it can act - on the deck's Set all.
    */}
    {/*
      A FIELDSET SO "LOCKED" IS THE PLATFORM'S OWN (owner, 2026-11-30: "when it is generating, no button should be
      allowed to touch the card"). `disabled` on a fieldset disables every control inside it for the pointer AND the
      keyboard, which a CSS `pointer-events` rule would not. Changing the type mid-run would re-run detection under a
      pipeline that is still writing this card.
    */}
    <fieldset className="row-purpose" disabled={generating}>
      {/* "Any model" is offered on every card now (round 23): an answer about ONE file, with no type of its own. */}
      <PurposeSelect value={unit.anyModel ? ANY_MODEL.value : purpose} lang={lang} ui={`items-purpose-${unit.id}`} onChange={onPurpose} onAnyModel={onAnyModel} />
      {/*
        THE GEAR BESIDE THE TYPE (owner, 2026-11-30; Fable + Codex, round 20): this model's recipe and its numbers, in
        the same Support settings window the Supports step's gear opens. Only once the card has a type (a recipe is per
        type) and not for a denture, whose supports build through their own flow and read no recipe.
      */}
      {purpose !== undefined && kind !== 'denture' ? <button type="button" className="row-settings" data-ui={`items-settings-${unit.id}`}
        aria-label={t('Support settings')} title={t('Open the support settings for this model.')}
        onClick={(event) => { event.stopPropagation(); onSettings(); }}><Icon name="settings" /></button> : null}
      {/*
        THE ID LABEL ON THE CARD (owner, 2026-12-02: "i fail to find where edit the label, maybe label can be set in the
        card"). The same `labelText` the Supports step's ID label row writes, embossed on the raft; typed here before
        Auto-gen it is kept by it (`dentalLabelCommands` fills in the default only when it is empty). Every dental card
        has one, a denture included; an Any model card does not - its supports carry no dental label.
      */}
      {/* Its own line, named in words: beside the type it left about 29px for eight characters on a 208px card. */}
      {purpose !== undefined && !unit.anyModel ? <label className="row-label-field" onClick={(event) => event.stopPropagation()}
        title={t(kindText('Letters, digits and "-" only, up to 8. Embossed on the raft so printed aligners can be told apart', kind))}>
        <span>{t('ID label')}</span>
        <input className="row-label" type="text" inputMode="text" autoComplete="off" spellCheck={false}
          data-ui={`items-label-${unit.id}`} value={resolveSettings(unit.settings).labelText} placeholder={DEFAULT_DENTAL_LABEL}
          maxLength={DENTAL_LABEL_MAX} onChange={(event) => onLabel(filterDentalLabel(event.target.value))} />
      </label> : null}
      {/*
        NO RECIPE ON THE CARD (owner, 2026-11-30: "would it be best to just be managed in edit support tab?"). The
        support numbers are a setting of the Supports step, chosen, saved and made the default in its recipe row
        (`src/recipes/RecipeRow.tsx`); Auto-gen builds with that default. The card says what the file is and where it
        stands - a second copy of a step's settings on it was a decision asked before anything existed to judge.
      */}
    </fieldset>
    {/*
      ONE CELL FOR BOTH KEYS. Retry only exists on a failed row, so it was an EIGHTH child in a
      seven-column grid: the row wrapped and Remove dropped onto a second line, overlapping the row
      below. A cell that holds whatever keys the row has keeps every row exactly one line tall.
    */}
    <span className="row-actions">
    {/*
      OPEN IS GATED ON THE ANSWER, like everything else that acts through a profile. The flow is
      job-specific - a denture has no Rim step - so opening a model nobody has named would have to
      invent which chain to walk. The row's own control is a few pixels away.
    */}
    {/*
      NO SEPARATE RUN LINE ANY MORE (round 19): a finished run's count is the Supports mark's label ("94 supports"),
      and a run's bad news - a stop, or an angle check that held nothing - is a warn or fail mark with its sentence
      under the marks. A doubtful angle is the ANGLE mark's triangle, so it can no longer read as a quiet success.
    */}
    {/*
      AUTO-GEN: absent unless this card may use it (owner's ruling 4). What "may" means is one
      function, `src/autoGen/eligibility.ts`, and the queue asks the same one - so the key cannot
      appear on a card the queue would refuse.

      AND ABSENT WHILE THIS CARD IS IN THE QUEUE. The hook refuses a second press for the same unit,
      so leaving the key up was safe and still wrong: a control that cannot act must not look as
      though it can, and the card is already saying "Generating supports…" over its own picture.
      Found by pressing it and watching the card.
    */}
    {heldWords && !autoGenSaid && !generating ? <span className="autogen" data-ui={`items-inprogress-${unit.id}`}
      title={t(heldWords)}>{t(heldWords)}</span> : null}
    {autoGenReady && !generating ? <button type="button" className={`row-autogen${firstPress ? ' primary' : ''}`} data-ui={`items-autogen-${unit.id}`}
      title={t('Orient it, find its support area and place its supports, without opening it.')}
      onClick={(event) => { event.stopPropagation(); onAutoGen(); }}>{t('Auto-gen')}</button> : null}
    {/*
      OPEN IS NOT OFFERED WHILE THIS CARD IS IN THE QUEUE. Opening it under its own run lets the
      operator turn the model with the gizmo at Step 1 while the placement is in flight - and the
      pipeline lands those tips against its OWN copy of the scene, so nothing refuses them and the
      supports belong to a pose that no longer exists. The footer's Start key can still reach the
      card, which is why `startItem` cancels as well: this is the half that stops it being offered.
    */}
    {/*
      AN "ANY MODEL" CARD'S OWN KEYS (round 23): Auto-gen lays it on its largest flat face and supports it anywhere it
      needs; Adjust opens it in the plain editor (where Lay flat and Generate are). It has no dental steps to open.
    */}
    {unit.anyModel && !unit.supports && !generating ? <button type="button" className={`row-autogen${firstPress ? ' primary' : ''}`} data-ui={`items-any-autogen-${unit.id}`}
      title={t('Lay it on its largest flat face and place supports wherever it needs them, without opening it.')}
      onClick={(event) => { event.stopPropagation(); onAnyAutoGen(); }}>{t('Auto-gen')}</button> : null}
    {unit.anyModel && !generating ? <button type="button" className="row-open" data-ui={`items-any-open-${unit.id}`}
      title={t('Open it in the 3D editor to turn it, lay it flat, or add and remove supports.')}
      onClick={(event) => { event.stopPropagation(); onAnyOpen(); }}>{t('Adjust this model')}</button> : null}
    {purpose !== undefined && !generating ? <button type="button" className="row-open" data-ui={`items-open-${unit.id}`}
      title={built ? t('Open the Supports step to add, move or remove its supports.') : t('Orient it and place its supports by hand.')}
      onClick={(event) => { event.stopPropagation(); onOpen(); }}>{built ? t('Edit supports') : t('Adjust this model')}</button> : null}
    {/*
      EXPORT ON THE CARD ITSELF, once it has supports (owner, 2026-11-30), on the same row as Edit supports: the two
      things to do with a built model. "Export all STL" at the foot stays for the whole case.
    */}
    {built && !generating ? <button type="button" className="row-export" data-ui={`items-export-${unit.id}`}
      disabled={exporting} title={t('Write this model and its supports to one STL file.')}
      onClick={(event) => { event.stopPropagation(); onExport(); }}>{t('Export STL')}</button> : null}
    {detected?.kind === 'failed' ? <button type="button" className="retry" data-ui={`items-retry-${unit.id}`}
      title={t('Check this file again.')}
      onClick={(event) => { event.stopPropagation(); onRetry(); }}>{t('Retry')}</button> : null}
    </span>
  </li>;
}
