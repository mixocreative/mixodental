// Copyright (c) Mixo Creative.

import { kindOfProfile, profileIdsOf, type DentalKind } from '@mixo-geocore/host/dental/dentalKind';
import { shippedBadge, shippedCategory } from '../dentalTypes/typesReady';
import { appDefaultProfile } from '../dentalTypes/appDefaults';
import type { TypeCategory } from '../dentalTypes/typeFile';

/**
 * THE ANSWERS TO "WHAT ARE YOU MAKING?" — in one list, and this is the only one.
 *
 * TWO LEVELS, BECAUSE THE ENGINE HAS TWO (owner, 2026-11-18: *"the icons be shown as category
 * dropdown, then each types"*). The structure is already in `@mixo-geocore/host/dental/dentalKind`
 * and this only names it for the UI:
 *
 * - **CATEGORY** is what the operator answers — aligner, retainer or denture (`TypeCategory`). Each runs on an
 *   engine pipeline (`DentalKind`, aligner or denture), and the two are NOT the same list: a retainer is its own
 *   category on the aligner pipeline (owner, 2026-11-28). `CATEGORY_TABLE` says which pipeline each one runs.
 * - **TYPE** is a profile id WITHIN a category (`profileIdsOf`): the actual numbers the engine runs
 *   with. Today each family ships exactly one, and the deck briefly showed no type control at all
 *   for that reason — which the owner caught on 2026-11-18: *"deck fail to show type, only show
 *   category, dangerous gap it is."* A single option is still a READOUT of which profile is in
 *   force, and that is not the same thing as a question with one answer. `PurposeSelect` draws it
 *   whenever a category is chosen; a second profile file turns the readout into a choice with no
 *   code change.
 *
 * WHY THIS FILE EXISTS AT ALL. The question is asked in three renderings — the big keys on the entry
 * screen, a control on EVERY card (the answer belongs to the file), and `Set all`, which is an
 * action on the cards rather than a question about the case. Three renderings of one question must
 * not be three copies of its answers.
 *
 * AND BECAUSE THE ANSWERS ARE THE OPEN QUESTION. A night guard is none of these — the commonest
 * chairside object has no true answer here, and the axis may be wrong altogether
 * (shell-with-a-trim-line vs solid body, rather than product). That is open question 4 in
 * `docs/design.md#2026-11-17-flow-map`, and when it settles THIS is what changes.
 *
 * `label` is the English string, which IS the i18n key (`src/i18n.ts`); `icon` names a drawing in
 * `src/ui/assets/art/`.
 */
export interface PurposeCategory {
  /** What the operator answers: the category a type is filed under (`types/<category>/`). */
  readonly category: TypeCategory;
  /** The engine pipeline it runs on - a retainer is printed exactly as an aligner is. */
  readonly kind: DentalKind;
  /** The profile a case of this category starts on: the family's reference profile. */
  readonly id: string;
  /** The English string, and the translation key. */
  readonly label: string;
  /** The art file, for the renderings that show a picture. */
  readonly icon: string;
}

/**
 * THE CATEGORY TABLE - the one list a developer edits to give a category its name and icon.
 *
 * - `label`: the English name shown to the operator, which is also its translation key: add the same key to
 *   `src/locales/ja.ts` and `src/locales/zh-Hant.ts` (Taiwan wording).
 * - `icon`: the file `src/ui/assets/art/<icon>.svg` (48x48 pixel art, like the others). Drop the file in that
 *   folder - `src/ui/Art.tsx` picks up every SVG there - and name it here. `purposes.test.ts` fails if the file is
 *   missing.
 *
 * A category is an engine pipeline, so the list of KINDS lives in the engine (`DentalKind`); once a kind is added
 * there, this file does not compile until the kind has a row here. The step-by-step is in `src/components/README.md`,
 * "Adding a category". Types inside a category are data, not code: see `types/README.md`.
 */
export const CATEGORY_TABLE: Record<TypeCategory, { kind: DentalKind; label: string; icon: string }> = {
  aligner: { kind: 'aligner', label: 'Aligner', icon: 'aligner' },
  /*
   * A RETAINER IS ITS OWN CATEGORY ON THE ALIGNER PIPELINE (owner, 2026-11-28: "retainer should be a new category and
   * now only hv generic type. not a type of aligner"). The engine has no retainer kind and needs none: the shell is
   * printed exactly as an aligner is. So the category is the app's, its types are files in `types/retainer/`, and it
   * is listed only while one of them loaded - a key with no profile behind it would throw at the first job.
   */
  retainer: { kind: 'aligner', label: 'Retainer', icon: 'retainer' },
  denture: { kind: 'denture', label: 'Denture', icon: 'denture' },
};

/** The category a profile is filed under: a saved type's own category, else its engine kind (a built-in). */
const filedUnder = (profileId: string): TypeCategory | undefined => {
  if (!profileId) return undefined;
  const saved = shippedCategory(profileId);
  if (saved) return saved;
  try { return kindOfProfile(profileId); } catch { return undefined; }
};

/**
 * The types within a category, in card order: the engine's profiles of its kind that are filed under it. An aligner no
 * longer lists the retainer types, which run on its pipeline but are not its types.
 */
export const typesOf = (category: TypeCategory): readonly string[] =>
  profileIdsOf(CATEGORY_TABLE[category].kind).filter((id) => filedUnder(id) === category);

/**
 * Every dental category, in menu order (aligner, retainer, denture). A FUNCTION, not a constant: a category made of
 * saved types exists only once `typesReady()` registered them, and a module constant is built at import, before that.
 * A built-in category starts on its family's reference profile; one with no built-in on the first of its types.
 */
export const purposeCategories = (): readonly PurposeCategory[] =>
  (Object.keys(CATEGORY_TABLE) as TypeCategory[]).flatMap((category) => {
    const { kind, label, icon } = CATEGORY_TABLE[category];
    // The app's own default for the kind (`appDefaults.ts`: the aligner starts on the saved Generic, density 1.5).
    const builtIn = category === kind ? appDefaultProfile(kind) : undefined;
    const id = builtIn ?? typesOf(category)[0];
    return id ? [{ category, kind, id, label, icon }] : [];
  });

/**
 * "Any model" — the answer that means NO DENTAL FLOW at all.
 *
 * It is a category the operator can choose and not a link off to one side, because it is an answer to
 * the same question: *these are not dental work.* It carries no profile, which is why it is kept out
 * of `PURPOSE_CATEGORIES` — every entry there must have a type to detect against. It is also the only
 * door to the bench (`src/scenes/sceneMap.ts` `doors`), so it cannot simply be dropped.
 */
export const ANY_MODEL = { value: 'any', label: 'Any model', icon: 'generic' } as const;

/** The category a profile id belongs to, for a control that has to show what is already chosen. */
export const categoryOf = (profileId: string | undefined): PurposeCategory | undefined => {
  const category = profileId === undefined ? undefined : filedUnder(profileId);
  return purposeCategories().find((entry) => entry.category === category);
};

/**
 * What picking category `next` (a category's default profile id) answers, given the profile in force: that default,
 * or undefined for "no change" when it is the category already in force. Answering the default there reset a saved
 * type (ALN back to G) - and on a worked row asked to throw its work away - for a click that changed nothing.
 */
export const categoryAnswer = (next: string, value: string | undefined): string | undefined =>
  value !== undefined && categoryOf(value)?.id === next ? undefined : next;

/**
 * THE BADGE FOR A TYPE: one letter in a rounded box, not a drawing.
 *
 * It WAS a drawing - a pixel letter G on the same 48x48 grid as the aligner and the denture - and
 * the owner's verdict was right: *"the GENERIC G icon is messed up, its ugly, doesnt look like a G,
 * u can just use a badge system, a round cornered badge, G for generic standard items."* A glyph
 * drawn as pixel art is legible at 144px on the entry screen and a smudge at 26px on a row, which
 * is the only size this one is ever shown at.
 *
 * A BADGE IS THE RIGHT SYSTEM FOR A TYPE, and not only for this one. A category is a THING and is
 * drawn as a picture of itself; a type is a NAME, and the letter is the shortest form of the name.
 * Text scales to any size, needs no file, costs nothing to add, and the next profile gets its badge
 * by adding one entry here rather than by someone drawing an icon nobody asked them to draw.
 *
 * The fallback is `G`, because an unlisted profile is a general-purpose one until somebody says
 * otherwise - which is exactly what both of today's profiles are.
 */
/** What a type wears: the letter, and the STYLE NAME that becomes its CSS class. */
export interface TypeBadge {
  /** 1 to 5 characters: a built-in's one letter, or the badge a saved type's user set (`types/README.md`). */
  readonly letter: string;
  /**
   * The design this badge wears, as `.purpose-badge--<style>` in `src/styles.css`. It is a NAME,
   * not a colour: the stylesheet decides what "generic" looks like, and this file never holds a
   * value a designer would want to change. Add a profile with a new style and the owner writes one
   * CSS rule for it - which is the whole reason it is a separate field rather than derived from the
   * profile id, since `.purpose-badge--reference-aligner` would make the stylesheet track ids.
   */
  readonly style: string;
}

/**
 * THE BADGE PER PROFILE. Both of today's profiles are the general-purpose one, so both wear `G` in
 * the `generic` style (owner, 2026-11-18: *"right now we onlg generic Denture, same icon G"*).
 */
const TYPE_BADGES: Readonly<Record<string, TypeBadge>> = {
  'reference-aligner': { letter: 'G', style: 'generic' },
  'reference-denture': { letter: 'G', style: 'generic' },
};

/**
 * The badge a profile wears: a saved type's own badge (its type file, owner 2026-11-22), else this table, else `G` -
 * an unlisted profile is general-purpose until somebody says otherwise. Saved types all wear the `generic` style.
 */
export const typeBadge = (profileId: string): TypeBadge => {
  const saved = shippedBadge(profileId);
  return saved ? { letter: saved, style: 'generic' } : TYPE_BADGES[profileId] ?? { letter: 'G', style: 'generic' };
};
