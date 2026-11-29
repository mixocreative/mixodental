/** Windows narrower than this stack the step panel along the bottom (phones); from here up it docks on the right. */
export const STEP_PANEL_BOTTOM_BELOW_PX = 721;

/** Px of the viewport a docked step panel covers: its 300 px plus the margins. */
export const STEP_PANEL_INSET_PX = 328;

/**
 * Px of the viewport Step 2's panel (the denture) or Step 3's (the aligner) covers on the right, for the fit-view
 * inset, so the model frames in the free area. None while the panel docks at the bottom of a phone-width window.
 */
export function stepPanelInset(session: { mode: string; dentalStage?: string | undefined }, windowWidth?: number): number {
  if (session.mode !== 'dental' || session.dentalStage !== 'review') return 0;
  const width = windowWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
  return width < STEP_PANEL_BOTTOM_BELOW_PX ? 0 : STEP_PANEL_INSET_PX;
}

type Box = { readonly left: number; readonly right: number; readonly width: number; readonly height: number };

/**
 * PX OF THE CANVAS THE DOCK ON ITS RIGHT ACTUALLY COVERS, MEASURED (UX sweep A10). `stepPanelInset` knows one panel at
 * one stage and a fixed width; Step 1's orientation panel was never counted, so in an 800px window a Fit framed the
 * aligner in the whole canvas with its right half under 272px of panel. A dock counts when it starts in the right half
 * of the canvas and is a column (over a third of its height) - a bar laid along the foot of a phone-width window is
 * not one, and framing round it would squeeze the model into a strip.
 */
export function measuredDockInset(canvas: Box, docks: readonly Box[]): number {
  if (canvas.width <= 0) return 0;
  let edge = canvas.right;
  for (const dock of docks) {
    if (dock.width > 0 && dock.left > canvas.left + canvas.width / 2 && dock.height > canvas.height / 3) edge = Math.min(edge, dock.left);
  }
  return Math.max(0, Math.round(canvas.right - edge));
}
