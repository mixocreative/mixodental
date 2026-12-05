// Copyright (c) Mixo Creative.

import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import { autoGenEligibility, failedRunAreaToUndo } from './eligibility';
import { waitUntil } from './waitUntil';
import { keepsManualArea, opensAtArea } from '../dental/flow';
import { sameData } from '../state/history';
import { runAutoGen, type AutoGenResult, type AutoGenStop } from './pipeline';
import type { DetectState } from '../items/detectState';
import type { AnalysisClient } from '../workers/analysisClient';
import { reduceScene } from '../state/project';
import type { PrintScene, SceneCommand } from '../state/project';
import type { SupportRecipe } from '../recipes/supportRecipe';

/**
 * THE DECK'S AUTO-GEN QUEUE: the React layer, and the only one of the three that has any.
 *
 * `eligibility.ts` says whether a card may go, `pipeline.ts` takes one through Steps 1 to 3, and
 * this drives them - which card is running, which are waiting, what each one ended as, and the
 * Auto-gen all press. Owner's ruling 3 put the seam exactly here so the middle layer could be run
 * under Node against a real scan; everything in this file is the part that genuinely needs a
 * component tree.
 *
 * ONE AT A TIME, AND NOT AS A POLICY CHOICE. The analysis worker serves one job at a time (its
 * client queues the rest), so two pipelines in flight would interleave five jobs each and finish no
 * sooner - while doubling the resident meshes and the chance of an out-of-memory tab, which is the
 * failure this app's deck budget exists to warn about. Strictly one also makes "which card is
 * running" a fact rather than a guess.
 *
 * A CARD THAT STOPPED SAYS WHERE, because a queue that goes quiet on three of thirty is the silent
 * death this project's first law is about.
 *
 * WHAT A STOP LEAVES BEHIND DEPENDS ON WHERE IT HAPPENED, and an earlier version of this comment
 * claimed it left the unit untouched. It does not: the pipeline commits as it goes, so a stop at
 * the orient or area step has already turned the model, and a stop at the supports step has already
 * written the accepted policy. Those are in the scene history like any other change, so Undo takes
 * them back - but the card is not as it was found, and the operator can see that it is not.
 */

/** What one card is doing, or what became of it. */
export type AutoGenCard =
  /** Pressed, waiting for the card ahead of it. */
  | { readonly kind: 'queued' }
  /**
   * Running now, and the card says only that.
   *
   * NO PER-STEP LABEL, deliberately. The pipeline reports no progress and inventing one here would
   * mean the card claiming "orienting" through all five jobs. The real step is already on screen:
   * every job carries its own activity line ("Orienting X", "Placing dental contacts on X") into the
   * app's background-work readout, which is where a running job's detail belongs.
   */
  | {
    readonly kind: 'running';
    /** Which engine step is running (`AUTOGEN_STEPS` in `pipeline.ts`); absent before the first reports. */
    readonly step?: number;
  }
  /** Supports built. `angleCheck` carries the print-angle check's bad news, which must not be swallowed. */
  | {
    readonly kind: 'done'; readonly tips: number;
    readonly angleMovedDeg?: number;
    /** The print-angle check's verdict; `not-scanned` means no angle was checked at all. */
    readonly angleCheck?: 'none-held' | 'failed' | 'not-scanned';
    /*
     * NO RECIPE NAME ANY MORE (2026-11-30): it was kept only for the card's recipe chip to say "built with Thin", and
     * the chip is gone (the Support settings window names a model's recipe from the recipe book).
     */
  }
  /** Stopped, with the unit untouched. */
  | { readonly kind: 'stopped'; readonly stop: AutoGenStop };

interface Host {
  analysis: () => AnalysisClient;
  dispatch: (command: SceneCommand) => void;
  /** The scene as the queue must read it: current inside a promise, where state would be stale. */
  sceneRef: MutableRefObject<PrintScene>;
  /** `unitId` -> dental profile. A card nobody has named is not eligible, and the key is absent. */
  purposes: ReadonlyMap<string, string>;
  /** Each row's own orientation result: the gate reads this and nothing else. */
  detected: ReadonlyMap<string, DetectState>;
  /** The deck is at its model cap or memory allowance (`src/items/deckBudget.ts`). */
  atCap: boolean;
  /**
   * What this card is set to build with (`src/recipes/`), or `'missing'`.
   *
   * `'missing'` IS NOT SOFTENED into the default anywhere on the way here or after it: a selection
   * that cannot be resolved means the operator's instruction is unknown, and generating anyway
   * gives them supports they did not choose on a model they are about to print.
   */
  resolveRecipe: (unitId: string) => SupportRecipe | 'missing';
}

export function useAutoGen({ analysis, dispatch, sceneRef, purposes, detected, atCap, resolveRecipe }: Host) {
  const [cards, setCards] = useState<ReadonlyMap<string, AutoGenCard>>(new Map());
  /*
   * THE ANSWER IS READ WHEN THE CARD'S TURN COMES, not when the queue was started.
   *
   * `drain` runs across many awaits and would otherwise hold the `purposes` map it closed over. On a
   * case of thirty that is minutes, and re-answering a card in the middle of them is an ordinary
   * thing to do - so a card could be generated for the type the operator had just changed AWAY from,
   * which is the one defect this queue must never have.
   */
  const purposesRef = useRef(purposes);
  purposesRef.current = purposes;
  /** Read at each card's turn, for the same reason as the answer above. */
  const recipeRef = useRef(resolveRecipe);
  recipeRef.current = resolveRecipe;
  /** The ids still to run, in the order they were pressed. Held in a ref: the drain loop reads it between awaits. */
  const pending = useRef<string[]>([]);
  /**
   * WHICH UNIT IS RUNNING, and SEPARATELY whether a drain loop is alive. These were one variable and
   * that was a defect: `cancel` cleared it to stop the queue, so a fresh press opened a SECOND drain
   * while the first was still awaiting a worker - and when the first woke it cleared the marker
   * again, erasing the second drain's claim, so a third could start and two pipelines could run on
   * one unit with separate scene copies. One variable answering two questions cannot answer either
   * reliably.
   */
  const running = useRef<string | undefined>(undefined);
  const draining = useRef(false);
  /** Bumped by `cancel`, so a pipeline mid-flight stops at its next step instead of writing its answer. */
  const generation = useRef(0);
  /**
   * Cards whose run the operator stopped FROM THE CARD. Such a stop takes its area back like a failed
   * run does: nobody is editing the model (the card is still on the deck), so the half-written Step 2
   * would only block Auto-gen with no one having asked for it. A stop by OPENING the card keeps it.
   */
  const undoOnCancel = useRef(new Set<string>());

  const put = useCallback((unitId: string, card: AutoGenCard | undefined) => {
    setCards((current) => {
      const next = new Map(current);
      if (card) next.set(unitId, card);
      else next.delete(unitId);
      return next;
    });
  }, []);

  /**
   * Drain the queue, one card at a time, until it is empty.
   *
   * `live` IS THE WHOLE OF THE STALENESS MODEL HERE, and it is asked by the pipeline after every
   * await. Three things make a card stale: the operator cancelled (the generation moved), the unit
   * left the plate, or the file was replaced. All three mean the answer in flight belongs to a scene
   * that no longer exists, and writing it would be the worst kind of defect this queue can have -
   * supports attached to the wrong model.
   */
  const drain = useCallback(async () => {
    if (draining.current) return;
    draining.current = true;
    const mine = generation.current;
    try {
    while (pending.current.length > 0 && generation.current === mine) {
      const unitId = pending.current.shift()!;
      const profile = purposesRef.current.get(unitId);
      const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
      if (!unit || !profile) { put(unitId, undefined); continue; }
      /*
       * THE WORK FACTS ARE ASKED AGAIN AT THIS CARD'S TURN (Codex, D5): it was eligible when pressed, but a queue of
       * thirty runs for minutes, and a card opened and left at Step 2 meanwhile must not be run over.
       */
      if (unit.supports !== undefined || keepsManualArea(unit, profile) || opensAtArea(unit, profile) || unit.orientChosen === 'hand') { put(unitId, undefined); continue; }
      const areaBefore = unit.dental;
      /*
       * THE RECIPE IS RESOLVED AT THIS CARD'S TURN, like its type: a case of thirty takes minutes,
       * and an operator who switches a later card's recipe while an earlier one runs means it.
       *
       * NOT "a deletion in another tab", which an earlier version of this comment claimed: nothing
       * re-reads storage mid-session, so a second tab's deletion is not observed until this one
       * reloads. Saying so is cheaper than a reader trusting a guarantee that is not there.
       */
      const recipe = recipeRef.current(unitId);
      if (recipe === 'missing') { put(unitId, { kind: 'stopped', stop: { at: 'recipe', because: 'missing' } }); continue; }
      running.current = unitId;
      put(unitId, { kind: 'running' });
      /*
       * THE PIPELINE'S VIEW OF THE SCENE IS KEPT HERE, REDUCED LOCALLY, and the first version of this
       * got it wrong in the one way App.tsx already warns about twice.
       *
       * `sceneRef.current = scene` happens during RENDER. `dispatch` goes through a reducer, so the
       * render has NOT happened when the next line runs - `sceneRef.current` is one render behind a
       * dispatch. Reading it back as "the scene after this commit" therefore returned the scene
       * BEFORE it, so every step after the first computed from a stale unit: the accepted policy was
       * invisible to the placement step, `dentalPlacementJobOf` answered undefined, and the card said
       * "Generating supports failed" on a model the same pipeline finishes in 12 s under Node. Found
       * by pressing the key and watching the card, not by reasoning - `startItem` and
       * `useImportFiles` both carry this warning and I walked into it anyway.
       *
       * So the host applies each batch to its OWN copy with the same reducer the app uses, and hands
       * that back. The dispatches still land in order, so the real scene ends in the same state; this
       * copy exists only so the NEXT step reads what the last one wrote.
       */
      let working = sceneRef.current;
      let result: AutoGenResult;
      try {
        result = await runAutoGen(unitId, profile, {
          engine: analysis(),
          scene: () => working,
          commit: (commands) => {
            const batch: SceneCommand = { type: 'batch', commands: [...commands] };
            dispatch(batch);
            working = reduceScene(working, batch);
            return working;
          },
          /*
           * `live` READS THE REAL SCENE, not the copy: the question is whether the operator has taken
           * this unit away, and only the app's own scene can answer that. A render behind is fine
           * here - the next step asks again.
           */
          live: (id) => generation.current === mine && sceneRef.current.units.some((candidate) => candidate.id === id),
          // Only while this run is still the current one: a cancelled run must not repaint its card.
          step: (index) => { if (generation.current === mine) put(unitId, { kind: 'running', step: index }); },
        }, recipe);
      } catch {
        // A throw from the worker client is a stop like any other: the card says so and the queue goes on.
        result = { kind: 'stopped', stop: { at: 'supports', because: 'failed' } };
      }
      /*
       * `running` IS CLEARED ONLY AFTER THE CARD IS WRITTEN (review, 2026-12-01), not here: the stopped branch below waits
       * up to 500 ms for a render, the card still shows Cancel meanwhile, and a Cancel pressed then found no running
       * card - so the generation never moved and the card came back as "stopped" after the operator cancelled it.
       */
      // A stopped run takes back the area it wrote, so the card is not left looking like Step 2 work (D5).
      if (result.kind === 'stopped') {
        const wrote = working.units.find((candidate) => candidate.id === unitId);
        const realUnit = () => sceneRef.current.units.find((candidate) => candidate.id === unitId);
        /*
         * `sceneRef` IS ONE RENDER BEHIND (Codex, 2026-11-29): a placement that fails at once returns before React has
         * rendered the area commit, so the real unit still showed no area, the rule said "not ours" and Retry was lost.
         * Wait, briefly, for the render that shows it. A unit whose area really is gone just costs the wait.
         */
        if (wrote?.dental !== undefined) {
          await waitUntil(() => realUnit()?.dental !== undefined, 20, () => new Promise((resolve) => { window.setTimeout(resolve, 25); }));
        }
        const now = realUnit();
        const cancelled = generation.current !== mine && !undoOnCancel.current.delete(unitId);
        if (failedRunAreaToUndo({ cancelled, before: areaBefore, wrote: wrote?.dental, now: now?.dental, built: now?.supports !== undefined }, sameData)) {
          dispatch({ type: 'dental/clear', unitId });
        }
      }
      if (generation.current !== mine) return;
      put(unitId, result.kind === 'done'
        ? {
          kind: 'done', tips: result.tips,
          ...(result.angleMovedDeg === undefined ? {} : { angleMovedDeg: result.angleMovedDeg }),
          ...(result.angleCheck === undefined ? {} : { angleCheck: result.angleCheck }),
        }
        : { kind: 'stopped', stop: result.stop });
      running.current = undefined;
      }
    } finally {
      /*
       * THE LOOP OWNS THE CLEAN-UP, including when it abandons mid-queue. A cancel that happened
       * while this was awaiting left any work pressed AFTER it in `pending`, and nothing would have
       * drained that - the new press was refused by this drain's own claim. So the last act of a
       * stale drain is to let the next one in.
       */
      draining.current = false;
      running.current = undefined;
      if (generation.current !== mine && pending.current.length > 0) void drain();
    }
  }, [analysis, dispatch, put, sceneRef]);

  /**
   * The gate, for one card. The two work facts come from the UNIT rather than from this hook's
   * state, because they survive a reload and this hook's maps do not: a card generated in a previous
   * sitting still carries its supports.
   */
  const eligible = useCallback((unitId: string) => {
    const unit = sceneRef.current.units.find((candidate) => candidate.id === unitId);
    const profile = purposes.get(unitId);
    return autoGenEligibility({
      answered: profile !== undefined,
      detect: detected.get(unitId),
      atCap,
      /*
       * THE UNIT IS THE ONLY SOURCE for whether supports exist, and ORing in this sitting's done
       * card was wrong in the case that matters: open an auto-generated model, go Back to Step 1 -
       * which re-orients and deletes its supports - and the key stayed withheld on a card that now
       * has none, with no way to generate it again except walking it by hand.
       *
       * The render-window this was guarding does not exist: the commit that lands the supports is
       * dispatched BEFORE `put` writes the done card, so the render that first shows "done" already
       * has them.
       */
      built: unit?.supports !== undefined,
      ownArea: unit !== undefined && keepsManualArea(unit, profile),
      inProgress: unit !== undefined && opensAtArea(unit, profile),
      handAngle: unit?.orientChosen === 'hand',
    });
  }, [atCap, detected, purposes, sceneRef]);

  const start = useCallback((unitId: string) => {
    if (!eligible(unitId).ready || pending.current.includes(unitId) || running.current === unitId) return;
    pending.current.push(unitId);
    put(unitId, { kind: 'queued' });
    void drain();
  }, [drain, eligible, put]);

  /**
   * Auto-gen all: every card that may go, in the order they are on the plate.
   *
   * IT TAKES THE IDS RATHER THAN READING THE SCENE, because the deck shows the cards in its own
   * order (needs-you first) and the operator means "these, as I see them". Cards that may not go are
   * silently left out - they already say why on their own face, and a second explanation per card in
   * a case of thirty is noise.
   */
  const startAll = useCallback((unitIds: readonly string[]) => {
    for (const unitId of unitIds) start(unitId);
  }, [start]);

  /**
   * Stop just this card's run, if it is the one running. Used when the operator opens a model.
   *
   * OPENING A CARD USED TO STOP THE WHOLE CASE. `startItem` cancelled unconditionally, so looking at
   * one finished model part way through a queue of thirty emptied the queue - and `cancel` deletes
   * the queued cards, so the other twenty-eight came back looking as though they had never been
   * pressed. The race that needed cancelling is narrow and specific: the operator editing the very
   * model a pipeline is mid-way through.
   *
   * IT STOPS WITHOUT A WORD, ON PURPOSE (UX sweep D7: Fable C, Codex A; on a split Fable decides). Opening the card is
   * the visible act, nothing the operator made is lost - the run's area stays - and the card comes back offering
   * Auto-gen again, so one press recovers it. A status line set here would be replaced at once by the step's own line,
   * and a "stopped" mark would go stale the moment the file is worked by hand. The likely accidental path is the
   * footer Start during Auto-gen all, which usually targets the card that is running: if the owner objects, ask on
   * THAT key only, never a toast.
   */
  const cancelIfRunning = useCallback((unitId: string) => {
    /*
     * `running` IS RELEASED WITH THE BUMP (review, 2026-12-01): left set, it held until the abandoned worker call came
     * back - seconds - and `start` refused this card meanwhile, so Cancel then Auto-gen was a dead click. The stale
     * drain still owns `draining`, so the new press queues and runs after it, never beside it.
     */
    if (running.current === unitId) {
      generation.current += 1;
      running.current = undefined;
    }
    pending.current = pending.current.filter((id) => id !== unitId);
    put(unitId, undefined);
  }, [put]);

  /**
   * THE CARD'S OWN CANCEL (owner, 2026-11-30): stop this card, queued or running, and put it back as it
   * was - the area its run wrote is taken off again, which `cancelIfRunning` (the open-the-card path)
   * deliberately does not do.
   */
  const cancelCard = useCallback((unitId: string) => {
    if (running.current === unitId) undoOnCancel.current.add(unitId);
    cancelIfRunning(unitId);
  }, [cancelIfRunning]);

  /** Stop: the running pipeline abandons at its next step, the queue empties, finished cards keep their answer. */
  const cancel = useCallback(() => {
    generation.current += 1;
    const dropped = pending.current;
    pending.current = [];
    running.current = undefined;
    setCards((current) => {
      const next = new Map(current);
      for (const unitId of dropped) next.delete(unitId);
      for (const [unitId, card] of current) if (card.kind === 'running') next.delete(unitId);
      return next;
    });
  }, []);

  return {
    cards,
    /** Whether anything is running or waiting: the footer's Auto-gen all becomes Stop. */
    busy: cards.size > 0 && [...cards.values()].some((card) => card.kind === 'queued' || card.kind === 'running'),
    eligible,
    start,
    startAll,
    cancel,
    cancelIfRunning,
    cancelCard,
    /**
     * This sitting's finished run for a card, so an Open can carry its print-angle news into Step 3.
     *
     * READ OUT OF `cards`, which already holds it. A second map beside it was two records of one
     * run that could disagree - and a finished card is told apart by its UNIT having supports
     * anyway, which survives a reload where neither map does.
     */
    finished: (unitId: string) => {
      const card = cards.get(unitId);
      return card?.kind === 'done' ? card : undefined;
    },
  };
}
