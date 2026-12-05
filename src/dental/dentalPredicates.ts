/**
 * Where the dental flow is, as plain predicates over `UiState` / `EditSession`: which step, which mode, Edit or Prepare.
 * Shared by the mode registration (editingMode.ts) and the button table (dentalCommands.ts), so each says it once.
 */
import type { UiState } from '@mixo-geocore/editing/commands';
import type { EditSession } from '@mixo-geocore/editing/session';

/** Step 1 takes a dropped or chosen file only while it waits for one (not while reading the last). */
export function acceptsDentalDrop(state: EditSession): boolean {
  return state.mode === 'dental' && state.dentalStage === 'aligner' && state.dentalAligner !== 'loading';
}

/** Supports can be picked, added and deleted in dental Step 3, which reuses the Support Edit Mode tools. */
export const reviewing = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'review';
/** Dental Step 2: the area and its suggested tips (its four tools). */
export const area = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'area';
/** Rim define mode: Step 1's detour where the operator draws the rim detection could not find. */
export const rim = (s: Pick<UiState, 'mode' | 'dentalStage'>) => s.mode === 'dental' && s.dentalStage === 'rim';
/**
 * Edit rim with something to draw on: every case but a DETECTED aligner area before Draw the rim by hand, where the
 * mode shows the detected outline only - there is nothing of the operator's to close, clear or finish yet.
 */
export const drawingRim = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalRimCase'>) => rim(s) && s.dentalRimCase !== 'detected';
/**
 * RIM AS STEP 1 (round 39): an aligner's rim in the forward flow is a STEP, not a mode - the title reads "Rim · 1 / 4"
 * (DentalBar) - so it is left like Step 1 was: the Back arrow goes to the files, and ONE forward key, Next, goes on to
 * the print angle with the rim on screen. Edit's rim detour and a denture's rim stay a mode (Cancel / Done).
 * Why not Cancel here: Back on the print angle now OPENS this step, so a Cancel that returned to the print angle made
 * the two keys a loop with no way to the files (Fable D, Codex B; docs/design.md round 39).
 */
export const isRimStep = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing' | 'dentalKind'>) =>
  rim(s) && !s.dentalEditing && s.dentalKind !== 'denture';
/** Rim as Step 1 with nothing of the operator's drawn, on a rim in force: Next keeps that rim and does not build. */
export const rimStepKeeps = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing' | 'dentalKind' | 'dentalRimDrawn' | 'dentalRimCase'>) =>
  isRimStep(s) && !s.dentalRimDrawn && s.dentalRimCase !== 'none-found';
/** A detour of Edit: its support area (Edit support area, or after Edit rim's Done). Left by Cancel or Done, back to Edit. */
export const detour = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing'>) => area(s) && s.dentalEditing === true;
/** Edit's own screen: a built file opened from the deck, on its supports. No step navigation lives here. */
export const editing = (s: Pick<UiState, 'mode' | 'dentalStage' | 'dentalEditing'>) => reviewing(s) && s.dentalEditing === true;

/**
 * Why a denture's Flip buttons are greyed on Step 1, or undefined when they work (also undefined off Step 1, where
 * they are hidden). A type without a front or teeth side says so: the flip acts inside the Orient graph's upDecision,
 * and a button that silently did nothing is the failure this guards against (plan E1).
 */
export const flipBlocked = (s: UiState): { key: string } | undefined => {
  if (s.mode !== 'dental' || s.dentalStage !== 'aligner' || s.dentalKind !== 'denture') return undefined;
  if (s.dentalNoSides) return { key: 'This type stands on a flat base: it has no front or teeth side to turn round.' };
  return scanBlocked(s);
};

/**
 * Why a denture's Step 1 key that needs the print-angle scan (Edit rim, both Flips) is greyed, or undefined when the
 * scan is in. TWO REASONS, NOT ONE (cia 2026-12-05, MD-10): "wait" is true only while the scan runs. A scan that failed
 * or was cancelled is not busy and never will be, and the old single line promised a wait that never ended. "Were not
 * scanned" holds for the cancelled case too, where no notice is on screen and this hint is the only explanation (Fable).
 */
export const scanBlocked = (s: Pick<UiState, 'dentalAlignerReady' | 'dentalProposed' | 'dentalTiltBusy'>): { key: string } | undefined => {
  if (!s.dentalAlignerReady || s.dentalTiltBusy) return { key: 'Wait until the print angles are checked.' };
  return s.dentalProposed ? undefined
    : { key: 'The print angles were not scanned, so the rim and sides are not known. Turn the denture with Free transform, then press Next.' };
};
