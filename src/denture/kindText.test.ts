import { describe, expect, it } from 'vitest';
import { resolve } from '@mixo-geocore/editing/commands';
import { READY } from '../dental/editing/uiFixture';
import { DICTIONARY } from '../i18n';
import { KIND_TEXT_KEYS, kindMessage, kindText, retainerLine } from './kindText';
import '../dental/editingMode';

describe('kindText', () => {
  it('words a dental line for the job kind, the aligner line as the key', () => {
    const step = 'Drop an aligner STL, or choose one. It is oriented automatically; adjust it with Free transform, then press Next.';
    expect(kindText(step, 'aligner')).toBe(step);
    expect(kindText(step, undefined)).toBe(step);
    expect(kindText(step, 'denture')).toMatch(/^Drop a denture STL/);
    expect(kindText('Support Edit Mode', 'denture')).toBe('Support Edit Mode');
  });

  it('words a status message, its plural and its next sentence', () => {
    const finished = { key: 'Finished {n} aligner on the plate. Export STL or Save project to keep it.', vars: { n: 2 }, other: 'Finished {n} aligners on the plate. Export STL or Save project to keep them.', then: { key: 'Add an aligner first.' } };
    expect(kindMessage(finished, 'aligner')).toBe(finished);
    expect(kindMessage(finished, 'denture')).toEqual({ key: 'Finished {n} denture on the plate. Export STL or Save project to keep it.', vars: { n: 2 }, other: 'Finished {n} dentures on the plate. Export STL or Save project to keep them.', then: { key: 'Add a denture first.' } });
  });

  it('no denture line names the aligner, and both lines are translated', () => {
    for (const key of KIND_TEXT_KEYS) {
      const denture = kindText(key, 'denture');
      expect(denture, key).not.toMatch(/aligner/i);
      for (const [lang, dictionary] of Object.entries(DICTIONARY)) {
        expect(dictionary[key], `${lang}: ${key}`).toBeDefined();
        expect(dictionary[denture], `${lang}: ${denture}`).toBeDefined();
      }
    }
  });

  it('the dental commands speak of the denture in a denture job', () => {
    const review = { ...READY, mode: 'dental', dentalStage: 'review', dentalKind: 'denture' } as typeof READY;
    expect(resolve('dental.finish', review).hint).toBe('Finish this denture. It stays on the plate with its supports');
    expect(resolve('dental.addAnother', review).label).toBe('Add another denture');
    expect(resolve('dental.finish', { ...review, dentalKind: 'aligner' }).hint).toBe('Finish this aligner. It stays on the plate with its supports');
  });
});

/*
 * A RETAINER JOB NAMES THE RETAINER (UX sweep B1, 2026-11-29): its words are the aligner's with the object renamed,
 * and every such line has its ja and zh-Hant - derived by the same swap, so no aligner sentence can be missed.
 */
describe('the retainer words', () => {
  it('renames the object in every form, and nothing else', () => {
    expect(retainerLine('Add another aligner')).toBe('Add another retainer');
    expect(retainerLine('Aligners finished so far: {n}')).toBe('Retainers finished so far: {n}');
    expect(kindText('Finish this aligner. It stays on the plate with its supports', 'retainer')).toBe('Finish this retainer. It stays on the plate with its supports');
    // The article follows the noun: "an aligner" becomes "a retainer", never "an retainer".
    expect(kindMessage({ key: 'Add an aligner first.' }, 'retainer').key).toBe('Add a retainer first.');
    expect(retainerLine('An aligner is ready')).toBe('A retainer is ready');
  });

  it('has a translation for the retainer line of every aligner sentence, naming the retainer', () => {
    const alignerKeys = Object.keys(DICTIONARY.ja).filter((key) => /\baligners?\b/i.test(key));
    expect(alignerKeys.length).toBeGreaterThan(40);
    // The translation of the aligner line with the object word swapped (a line that never names it stays as it is).
    for (const key of alignerKeys) {
      expect(DICTIONARY.ja[retainerLine(key)], key).toBe(DICTIONARY.ja[key]!.replace(/アライナー/g, 'リテーナー'));
      expect(DICTIONARY['zh-Hant'][retainerLine(key)], key).toBe(DICTIONARY['zh-Hant'][key]!.replace(/牙套/g, '維持器'));
    }
    expect(DICTIONARY.ja[retainerLine('Add another aligner')]).toMatch(/リテーナー/);
  });

  /* UX sweep B3/B4 (2026-12-05): three command lines skipped `kindText`, so a retainer job read "aligner" there. */
  it('the area tools, the rim key and the reading wait name the retainer in a retainer job', () => {
    const retainer = { ...READY, mode: 'dental', dentalKind: 'retainer' } as typeof READY;
    expect(resolve('dental.tool.paint', { ...retainer, dentalStage: 'area' }).hint).toBe('Paint dental support area anywhere on the retainer');
    expect(resolve('dental.tool.erase', { ...retainer, dentalStage: 'area' }).hint).toBe('Erase dental support area and its tips anywhere on the retainer');
    expect(resolve('dental.rim.enter', { ...retainer, dentalStage: 'aligner', dentalAlignerReady: false }).disabledReason).toEqual({ key: 'Wait for the retainer to finish reading.' });
  });

  /*
   * 牙套 MEANS ALIGNER, so only a line that names the aligner may use it (UX sweep B9): 28 lines rendered "dental" -
   * aligners AND dentures - as 牙套, and a denture job in Chinese read "aligner support area".
   */
  it('keeps the zh-Hant word for aligner on lines that name the aligner', () => {
    const misnamed = Object.entries(DICTIONARY['zh-Hant'])
      .filter(([key, text]) => /牙套/.test(text) && !/\baligners?\b/i.test(key))
      .map(([key]) => key);
    expect(misnamed).toEqual([]);
  });
});
