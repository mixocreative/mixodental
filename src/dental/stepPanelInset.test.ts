import { describe, expect, it } from 'vitest';
import { STEP_PANEL_INSET_PX, stepPanelInset } from './stepPanelInset';
import { measuredDockInset } from './stepPanelInset';

const review = { mode: 'dental', dentalStage: 'review' };

describe('stepPanelInset', () => {
  it('the panel docks right from 721 px up, tablet-wide windows included', () => {
    expect(stepPanelInset(review, 900)).toBe(STEP_PANEL_INSET_PX);
    expect(stepPanelInset(review, 1280)).toBe(STEP_PANEL_INSET_PX);
    expect(stepPanelInset(review, 721)).toBe(STEP_PANEL_INSET_PX);
  });
  it('a phone-width window stacks the panel at the bottom: no inset', () => {
    expect(stepPanelInset(review, 720)).toBe(0);
  });
  it('other steps have no panel on the right', () => {
    expect(stepPanelInset({ mode: 'dental', dentalStage: 'aligner' }, 1280)).toBe(0);
    expect(stepPanelInset({ mode: 'off' }, 1280)).toBe(0);
  });
});

describe('measuredDockInset (UX sweep A10)', () => {
  const canvas = { left: 0, right: 800, width: 800, height: 542 };
  it('counts the orientation panel docked on the right at Step 1, as measured at 800px', () => {
    expect(measuredDockInset(canvas, [{ left: 514, right: 786, width: 272, height: 341 }])).toBe(286);
  });
  it('ignores a bar along the foot and a dock in the left half', () => {
    expect(measuredDockInset(canvas, [{ left: 14, right: 786, width: 772, height: 300 }])).toBe(0);
    expect(measuredDockInset(canvas, [{ left: 520, right: 786, width: 266, height: 60 }])).toBe(0);
  });
  it('takes the widest when two docks are on the right', () => {
    expect(measuredDockInset(canvas, [{ left: 600, right: 786, width: 186, height: 400 }, { left: 450, right: 786, width: 336, height: 400 }])).toBe(350);
  });
});
