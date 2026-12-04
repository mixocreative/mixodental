import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DentalBar } from './DentalBar';
import { profileData } from '@mixo-geocore/host/dental/alignerProfiles';
import type { DentalReview } from '../dental/supports/DentalSupportsStep';
import { defaultSupportSettings } from '@mixo-geocore/host/core/supports/settings';
import type { Gesture } from '@mixo-geocore/editing/gesture';
import { resolve, type UiState } from '@mixo-geocore/editing/commands';
import { reviewWayOn } from '../dental/dentalCommands';

describe('DentalBar', () => {
  it('Step 1 asks for the file, then reads it, and shows a bad-file message in place', () => {
    const prompt = { kind: 'dental-aligner', phase: 'prompt', proposal: undefined, notices: [], profile: 'reference-aligner' } as Gesture & { kind: 'dental-aligner' };
    const ui = { mode: 'dental', dentalStage: 'aligner' } as UiState;
    const html = renderToStaticMarkup(<DentalBar gesture={prompt} unitName={undefined} ui={ui} send={() => {}} run={() => {}} />);
    // An aligner has four steps since round 38, Rim first; a found rim passes on its own, so the file opens here.
    expect(html).toContain('Print angle · 2 / 4');
    // The close button (the header's "Your files" moved onto the card) shows only when the host gives it a door.
    expect(html).not.toContain('data-ui="step-close"');
    expect(renderToStaticMarkup(<DentalBar gesture={prompt} unitName={undefined} ui={ui} onClose={() => {}} send={() => {}} run={() => {}} />)).toContain('data-ui="step-close"');
    expect(html).toContain('Place the aligner file here');
    expect(html).toContain('Choose STL file');
    expect(html).not.toContain('Use the selected model');
    expect(renderToStaticMarkup(<DentalBar gesture={prompt} selectedName="x" unitName="x" ui={ui} send={() => {}} run={() => {}} />)).toContain('Use the selected model');
    const bad = { ...prompt, notices: [{ kind: 'bad-file', message: { key: 'Not an STL file' } }] } as Gesture & { kind: 'dental-aligner' };
    expect(renderToStaticMarkup(<DentalBar gesture={bad} unitName={undefined} ui={ui} send={() => {}} run={() => {}} />)).toContain('role="alert"');
    const loading = { ...prompt, phase: 'loading' } as Gesture & { kind: 'dental-aligner' };
    const loadingHtml = renderToStaticMarkup(<DentalBar gesture={loading} unitName={undefined} ui={ui} send={() => {}} run={() => {}} />);
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).not.toContain('Place the aligner file here');
  });

  it('Step 1 after orientation offers Auto orientation, Back and Next, no Exit, plus its notices', () => {
    const ready = { kind: 'dental-aligner', phase: 'ready', profile: 'reference-aligner',
      proposal: { kind: 'proposal', diagnostics: { confidence: 0.9 } }, notices: [{ kind: 'mismatch' }, { kind: 'holes' }, { kind: 'uncertain' }] } as unknown as Gesture & { kind: 'dental-aligner' };
    const ui = { mode: 'dental', dentalStage: 'aligner', dentalAlignerReady: true, dentalProposed: true } as UiState;
    const html = renderToStaticMarkup(<DentalBar gesture={ready} unitName="sample" ui={ui} send={() => {}} run={() => {}} />);
    for (const word of ['Auto orientation', 'Back', 'Next', 'Keep Generic aligner', 'holes or non-manifold', 'different aligner type']) expect(html).toContain(word);
    expect(html).not.toContain('>Exit<');
    expect(html).not.toContain('Done');
  });

  it('Step 2 without an area says so', () => {
    const area = { kind: 'dental-area', brush: { kind: 'allow', radius: 2 }, edit: undefined, notices: [{ kind: 'no-area' }] } as Gesture & { kind: 'dental-area' };
    const html = renderToStaticMarkup(<DentalBar gesture={area} unitName="sample" ui={{ mode: 'dental', dentalStage: 'area' } as UiState} send={() => {}} run={() => {}} tipCount={0} previewStatus="idle" />);
    expect(html).toContain('No support area was detected');
    expect(html).toContain('>Back<');
    expect(html).not.toContain('>Exit<');
    expect(html).not.toContain('restore-step-area');
    const restorable = renderToStaticMarkup(<DentalBar gesture={area} unitName="sample" ui={{ mode: 'dental', dentalStage: 'area' } as UiState} send={() => {}} run={() => {}} tipCount={0} previewStatus="idle" restore={{ can: true, run: () => {} }} />);
    // The round key carries the icon, with the words kept for a screen reader - as Step 1 does.
    expect(restorable).toMatch(/data-ui="restore-step-area"[^>]*>.*Restore step</);
    expect(restorable).toContain("restore-round");
    expect(restorable.indexOf('restore-step-area')).toBeLessThan(restorable.indexOf('>Back<'));
  });

  it('shows Next without Done in Step 2, then Done only in Step 3', () => {
    const ui = { mode: 'dental', dentalPreviewReady: true } as UiState;
    const area = { kind: 'dental-area', brush: { kind: 'allow', radius: 2 }, edit: undefined, notices: [] } as Gesture & { kind: 'dental-area' };
    const areaHtml = renderToStaticMarkup(<DentalBar gesture={area} unitName="sample" ui={ui} send={() => {}} run={() => {}} tipCount={12} />);
    expect(areaHtml).toContain('Support area · 3 / 4');
    expect(areaHtml).toContain('12');
    expect(areaHtml).toContain('Proposed support tips');
    // The count is its own readout now, so the guidance no longer carries it mid-sentence.
    expect(areaHtml).toContain('may leave out tips');
    expect(areaHtml).toContain('dental-tip-count');
    expect(areaHtml).toContain('Next');
    expect(areaHtml).not.toContain('Done');
    const emptyHtml = renderToStaticMarkup(<DentalBar gesture={area} unitName="sample" ui={{ mode: 'dental' } as UiState} send={() => {}} run={() => {}} tipCount={0} previewStatus="ready" />);
    expect(emptyHtml).toContain('No safe support tips');
    expect(emptyHtml).not.toContain('>Done');

    const review = { kind: 'dental-review', edit: { kind: 'pick' } } as Gesture & { kind: 'dental-review' };
    /** The label of Step 3's way on, whichever of OK / Export STL the scene map leaves standing. */
const wayOn = () => resolve(reviewWayOn(), stepUi).label;
const stepUi = { mode: 'dental', dentalStage: 'review', dentalReviewReady: true, selection: 0, customisedActive: 0, addAction: 'add', tool: 'select', method: 'click', dragAction: 'select', canUndo: false, active: true, supported: true } as unknown as UiState;
    const base = {
      settings: defaultSupportSettings, onSetting: () => {},
      structure: { treeEnabled: true, bracesEnabled: true }, onStructure: () => {}, structureFixed: false, clickReach: { value: 1, onChange: () => {} },
      verdictPending: false, buildLanded: true, checked: true, rimGap: undefined, structureFallback: undefined, problems: [], outOfDate: false, rechecking: () => false, unitName: () => 'sample',
      onShow: () => {}, onFix: () => {}, onShowRim: () => {}, finishedCount: 0, backAsk: undefined, onBackConfirm: () => {}, onBackCancel: () => {},
    } satisfies DentalReview;
    const reviewHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady review={base} send={() => {}} run={() => {}} />);
    expect(reviewHtml).toContain('Supports · 4 / 4');
    // Density, Paint and Erase live in Step 2 only (D5).
    for (const word of ['Support density', 'Paint', 'Erase']) expect(reviewHtml).not.toContain(word);
    // Step 3 leads with the verdict and folds the settings behind Adjust, as denture Step 2 does: a reader
    // opens the step to learn whether the build is sound, not to find a slider.
    expect(reviewHtml).toContain('data-ui="aligner-review-line"');
    expect(reviewHtml).toContain('Supports ready. Every point is held.');
    expect(reviewHtml.indexOf('aligner-review-summary')).toBeLessThan(reviewHtml.indexOf('aligner-adjust'));
    expect(reviewHtml).toMatch(/data-ui="aligner-adjust-title" aria-expanded="false"/);
    for (const word of ['Tip size', 'Lift height', 'Tree branches', 'Cross-braces', 'edit-tool-add']) expect(reviewHtml).not.toContain(word);
    // The ID label is OUT of the fold, one row above Adjust (Fable + Codex review, 2026-11-27).
    expect(reviewHtml.indexOf('aligner-id-label')).toBeLessThan(reviewHtml.indexOf('aligner-adjust'));
    // Opened, Adjust leads with the tools and puts the settings after them (finding 12: at 1280x720 the
    // tools fell below the fold behind some 300 px of sliders).
    vi.stubGlobal('sessionStorage', { getItem: () => '1', setItem: () => {} });
    try {
      const openHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady review={base} send={() => {}} run={() => {}} />);
      expect(openHtml).toMatch(/data-ui="aligner-adjust-title" aria-expanded="true"/);
      expect(openHtml.indexOf('edit-tool-add')).toBeGreaterThan(0);
      expect(openHtml.indexOf('edit-tool-add')).toBeLessThan(openHtml.indexOf('Tip size'));
    } finally {
      vi.unstubAllGlobals();
    }
    // Step 3's way on is OK or its own Export depending on whether the bench exists to hand back
    // to (src/scenes/sceneMap.ts), so the test asks the registry rather than naming one of them.
    for (const word of [`>${wayOn()}<`, 'Add another aligner', 'Back']) expect(reviewHtml).toContain(word);
    expect(reviewHtml).not.toContain('>Exit<');
    const gapHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, rimGap: { outerMm: 4.2, openingMm: 8 } }} send={() => {}} run={() => {}} />);
    // A rim gap is a note, so under the folded shape it reaches the reader as the verdict line; the wording
    // itself is one click away, behind Details, with the rest of the check's findings.
    expect(gapHtml).toContain('1 thing to look at.');
    expect(gapHtml).toContain('review-summary is-look');
    expect(gapHtml).toContain('data-ui="aligner-review-details-toggle"');
    const fallbackHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, structureFallback: ['tree'] }} send={() => {}} run={() => {}} />);
    expect(fallbackHtml).toContain('1 thing to look at.');
    const prunedHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, structureFallback: ['brace-pruned'] }} send={() => {}} run={() => {}} />);
    expect(prunedHtml).toContain('1 thing to look at.');
    // Two notes at once count as two things to look at, not one.
    const bothHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, structureFallback: ['tree', 'brace-pruned'] }} send={() => {}} run={() => {}} />);
    expect(bothHtml).toContain('2 things to look at.');
    // The FIRST build has no verdict yet: that, and only that, is what "Building supports" is for.
    const buildingHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={{ ...stepUi, dentalReviewReady: false } as UiState} reviewReady={false} review={{ ...base, buildLanded: false }} send={() => {}} run={() => {}} />);
    expect(buildingHtml).toContain('Building supports');
    expect(buildingHtml).toMatch(new RegExp(`<button[^>]*disabled[^>]*>${wayOn()}<`));
    /*
     * x9b. A setting change drops `reviewReady` at once (the build no longer belongs to the object as it is
     * now), and the verdict on screen must then be DIMMED, not taken away: the reader keeps the sentence and
     * the evidence behind Details, and is told it is on its way out of date.
     */
    const restaleHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={{ ...stepUi, dentalReviewReady: false } as UiState} reviewReady={false}
      review={{ ...base, verdictPending: true, rimGap: { outerMm: 4.2, openingMm: 8 } }} send={() => {}} run={() => {}} />);
    expect(restaleHtml).not.toContain('Building supports');
    expect(restaleHtml).toContain('1 thing to look at.');
    expect(restaleHtml).toContain('is-look is-stale');
    expect(restaleHtml).toContain('aria-busy="true"');
    expect(restaleHtml).toContain('data-ui="aligner-review-details-toggle"');
    /*
     * x9b, the case the first attempt at this missed. Step 3 shows a verdict BEFORE anyone presses Check, so
     * at this point there is no stored check result: `verdictPending` is false, and leaning on it alone marked
     * nothing stale. A landed build plus a build that is no longer current IS out of date, on its own.
     */
    const noCheckYet = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={{ ...stepUi, dentalReviewReady: false } as UiState} reviewReady={false}
      review={{ ...base, verdictPending: false }} send={() => {}} run={() => {}} />);
    expect(noCheckYet).toContain('Supports ready. Every point is held.');
    expect(noCheckYet).toContain('is-stale');
    /*
     * Built, never checked (Fable + Codex review, 2026-11-27): the line must not claim "every point is held" before the
     * check has run on this build, and the Check key sits beside the line - in the action row, not behind Details.
     */
    const unchecked = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, checked: false }} send={() => {}} run={() => {}} />);
    expect(unchecked).not.toContain('Every point is held');
    expect(unchecked).toContain('Supports built, not checked yet. Press Check for unsupported spots.');
    const actions = unchecked.slice(unchecked.indexOf('review-actions'), unchecked.indexOf('aligner-review-details-toggle'));
    expect(actions).toContain('data-ui="aligner-check-run"');
    expect(noCheckYet).toContain('aria-busy="true"');

    // A build that FAILED is not a verdict on its way: keeping the old sentence would read as sound supports.
    const failedHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={{ ...stepUi, dentalReviewReady: false, dentalBuildFailed: true } as UiState} reviewReady={false}
      review={{ ...base, verdictPending: true }} send={() => {}} run={() => {}} />);
    expect(failedHtml).toContain('The supports could not be built.');
    expect(failedHtml).not.toContain('Supports ready. Every point is held.');
    const askHtml = renderToStaticMarkup(<DentalBar gesture={review} unitName="sample" ui={stepUi} reviewReady
      review={{ ...base, backAsk: { added: 2, removed: 1, customised: 0, reorients: false } }} send={() => {}} run={() => {}} />);
    expect(askHtml).toContain('2 added, 1 removed');
    expect(askHtml).toContain('Discard and go back');
  });

  /*
   * A PAINTED AREA HAS NO STRIP TO SIZE, and these three used to say otherwise. `useDentalTuning`
   * falls the tuning back to the aligner type's defaults for ANY policy, so the controls rendered for
   * a manual-area unit while its `change` returned on the first line - drag, thumb springs back,
   * nothing said. Both halves are pinned here: the controls are DISABLED rather than gone (the house
   * rule, so they still teach what tuning is), and the reason is on screen beside them.
   */
  it('shows the strip controls disabled, with the reason, when the area is painted', () => {
    const area = { kind: 'dental-area', brush: { kind: 'allow', radius: 2 }, edit: undefined, notices: [] } as Gesture & { kind: 'dental-area' };
    const render = (tuningFixed: boolean) => renderToStaticMarkup(<DentalBar gesture={area} unitName="sample"
      ui={{ mode: 'dental', dentalPreviewReady: true } as UiState} send={() => {}} run={() => {}} tuningFixed={tuningFixed}
      tuning={{ positionMm: 0.7, stripWidthMm: 1, density: 1 }} tuningLimits={profileData('reference-aligner').defaults} onTuningChange={() => {}} />);
    const fixed = render(true);
    // Still there, and still named: vanishing would teach "this area has no strip" silently.
    for (const word of ['Area width', 'Area position', 'Support density']) expect(fixed).toContain(word);
    expect(fixed).toContain('disabled');
    expect(fixed).toContain('This area is painted');
    expect(fixed).toContain('dental-area-fixed');
    // A detected area tunes as before: no disabled slider and no reason to give.
    const live = render(false);
    expect(live).not.toContain('disabled');
    expect(live).not.toContain('This area is painted');
    expect(live).toContain('type="range"');
  });

  it('shows live area width, area position and density, and Paint / Erase anywhere', () => {
    const area = { kind: 'dental-area', brush: { kind: 'allow', radius: 2 }, edit: undefined, notices: [] } as Gesture & { kind: 'dental-area' };
    const html = renderToStaticMarkup(<DentalBar gesture={area} unitName="sample"
      ui={{ mode: 'dental', dentalPreviewReady: true } as UiState} send={() => {}} run={() => {}}
      tuning={{ positionMm: 0.7, stripWidthMm: 1, density: 1 }} tuningLimits={profileData('reference-aligner').defaults} tuningBusy onTuningChange={() => {}} />);
    expect(html).toContain('Area width');
    expect(html).toContain('Area position');
    expect(html).toContain('Support density');
    expect(html).not.toContain('Rim setback');
    expect(html).not.toContain('<details');
    // The position may cross the edge: its slider starts below zero (the profile's limit).
    expect(html).toContain('min="-0.4"');
    expect(html).toContain('Paint');
    expect(html).toContain('Erase');
    expect(html).toContain('Updating support area');
    expect(html).toContain('type="range"');
    // Tree and Brace moved to Step 3.
    expect(html).not.toContain('Tree branches');
  });
});
