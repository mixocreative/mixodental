import type { DentalKind } from '@mixo-geocore/host/dental/dentalKind';
import type { Message } from '../i18n';

/*
 * The dental flow's words that name the job's object (Round D). The shared dental screens were written for the
 * aligner; each of their lines that names it has its denture line here, once. Callers keep the aligner sentence as
 * the key and ask `kindText` for the job's own; t() translates the result, so both sentences have ja and zh-Hant
 * entries. A key with no denture line is the same for both kinds.
 */

const DENTURE: Readonly<Record<string, string>> = {
  'Drop an aligner STL, or choose one. It is oriented automatically; adjust with the gizmo, then press Next.':
    'Drop a denture STL, or choose one. It is stood upright automatically; turn it with Free transform if needed, then press Next.',
  'Left the aligner on the plate without supports.': 'Left the denture on the plate without supports.',
  // Step 1's status line once the model is loaded: the same instruction its badge gives (stepOneText).
  'Review the orientation. Turn the aligner with the gizmo if needed.':
    'Review the print angle. Drag the dial: tips turn green with a path to the plate.',
  'No orientation was proposed for this aligner.': 'No orientation was proposed for this denture.',
  'Add an aligner first.': 'Add a denture first.',
  'Rotate the aligner to the proposed orientation again': 'Rotate the denture to the proposed orientation again',
  'Leave the dental flow and work on this aligner like any other model. Its supports and dental settings are removed':
    'Leave the dental flow and work on this denture like any other model. Its supports and dental settings are removed',
  'Finish this aligner. It stays on the plate with its supports': 'Finish this denture. It stays on the plate with its supports',
  'Add another aligner': 'Add another denture',
  // UX sweep B4 (2026-11-29): two aligner-only hints a denture was shown.
  'Keep the current orientation and review the proposed support area': 'Keep this print angle and go on to the supports',
  'Write this aligner and its supports to one STL file. The aligner stays on this step': 'Write this denture and its supports to one STL file. The denture stays on this step',
  'Finish this aligner and add the next one of the same type': 'Finish this denture and add the next one',
  'Finished {n} aligner on the plate. Export STL or Save project to keep it.': 'Finished {n} denture on the plate. Export STL or Save project to keep it.',
  'Finished {n} aligners on the plate. Export STL or Save project to keep them.': 'Finished {n} dentures on the plate. Export STL or Save project to keep them.',
  '{name} finished. Add the next aligner of the same type.': '{name} finished. Add the next denture.',
  '{n} aligner finished and ready on the plate. Export STL (right panel) or Save project to keep your work.':
    '{n} denture finished and ready on the plate. Export STL (right panel) or Save project to keep your work.',
  '{n} aligners finished and ready on the plate. Export STL (right panel) or Save project to keep your work.':
    '{n} dentures finished and ready on the plate. Export STL (right panel) or Save project to keep your work.',
  'click the aligner to add one; right-click or Ctrl+click removes.': 'click the denture to add one; right-click or Ctrl+click removes.',
  'Diameter of each support tip where it touches the aligner': 'Diameter of each support tip where it touches the denture',
  'How high the aligner stands above the plate. Supports are placed again': 'How high the denture stands above the plate. Supports are placed again',
  'Letters, digits and "-" only, up to 8. Embossed on the raft so printed aligners can be told apart':
    'Letters, digits and "-" only, up to 8. Embossed on the raft so printed dentures can be told apart',
  'Aligners finished so far: {n}': 'Dentures finished so far: {n}',
  'This aligner has too many triangles ({n}) for the dental flow. Simplify the file and drop it again.':
    'This denture has too many triangles ({n}) for the dental flow. Simplify the file and drop it again.',
  'Checking and orienting the aligner…': 'Checking and orienting the denture…',
  'The aligner is checked and turned the right way up automatically.': 'The denture is checked and stood upright automatically.',
  // Step 2 (P7c): one short line, and the support settings in plain words.
  'Review the supports, adjust the settings, then press Export STL.': 'Check the supports, then press Export STL.',
  'Review the supports: change the settings, add or delete supports, fix the problems, then press Export STL.': 'Check the supports, then press Export STL.',
  'Pillar size': 'Support thickness',
  'Lift height': 'Lift from plate',
  'Cross-braces': 'Extra bracing',
  'Cross-braces were omitted because they crossed the model. Review the supports before finishing.': 'Extra bracing was left out because it crossed the denture. Check the supports before you finish.',
  'Some cross-braces were left out where they crossed the model. Review the supports before finishing.': 'Some extra bracing was left out where it crossed the denture. Check the supports before you finish.',
  // Problem list `outside` entries: only an aligner policy reports islands outside its area today; the denture line keeps a mixed plate honest.
  '1 low point lies outside the dental support area and is left to the aligner shape.': '1 low point lies outside the allowed support area and is left to the denture shape.',
  '{n} low points lie outside the dental support area and are left to the aligner shape.': '{n} low points lie outside the allowed support area and are left to the denture shape.',
};

/**
 * WHOSE WORDS A LINE IS IN: the engine's two kinds, plus the RETAINER - its own category on the aligner pipeline
 * (owner, 2026-11-28), so every aligner sentence is also a retainer sentence with the object renamed. Keyed by the
 * engine kind alone, a retainer job said "aligner" on every screen (UX sweep B1, 2026-11-29).
 */
export type WordKind = DentalKind | 'retainer';

/**
 * An aligner sentence as the retainer's: the object renamed, nothing else. MECHANICAL ON PURPOSE - one rule for 60
 * sentences instead of 60 copies to keep in step. `src/i18n.ts` derives the ja and zh-Hant lines by the same swap of
 * the object word (アライナー, 牙套), which every aligner translation was checked to use (2026-11-29).
 */
export const retainerLine = (key: string): string => key
  // The article first: "an aligner" is "a retainer" (found by its own test - "Add an retainer first").
  // Template literals, not quotes: i18n.test.ts collects single-quoted runs as UI strings, and these are word parts.
  .replace(/\ban aligner\b/g, `a retainer`).replace(/\bAn aligner\b/g, `A retainer`)
  .replace(/\baligners\b/g, `retainers`).replace(/\baligner\b/g, `retainer`)
  .replace(/\bAligners\b/g, `Retainers`).replace(/\bAligner\b/g, `Retainer`);

/** The line `key` (an aligner sentence) in the words of `kind`; the key itself for the aligner, an unknown kind or a key with no denture line. */
export const kindText = (key: string, kind: WordKind | undefined): string =>
  (kind === 'denture' ? DENTURE[key] ?? key : kind === 'retainer' ? retainerLine(key) : key);

/** `message` (its sentence, plural and following sentence) in the words of `kind`. */
export function kindMessage(message: Message, kind: WordKind | undefined): Message {
  if (kind !== 'denture' && kind !== 'retainer') return message;
  return {
    ...message,
    key: kindText(message.key, kind),
    ...(message.other ? { other: kindText(message.other, kind) } : {}),
    ...(message.then ? { then: kindMessage(message.then, kind) } : {}),
  };
}

/** Every aligner sentence that has a denture line (the i18n test checks both are translated). */
export const KIND_TEXT_KEYS: readonly string[] = Object.keys(DENTURE);
