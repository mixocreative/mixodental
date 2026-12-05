import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TYPE_CATEGORIES } from '../src/dentalTypes/typeFile';
import { applyIntake, hashFile, INTAKE_CATEGORIES, planIntake } from './intake.mjs';

/** A temporary place with a samples root holding aligner/g, and an inbox of files to file. */
function place() {
  const base = mkdtempSync(join(tmpdir(), 'intake-'));
  const root = join(base, 'samples');
  mkdirSync(join(root, 'aligner', 'g'), { recursive: true });
  const inbox = join(base, 'inbox');
  mkdirSync(inbox);
  const file = (name: string, bytes: string) => { const path = join(inbox, name); writeFileSync(path, bytes); return { path, sha256: hashFile(path) }; };
  const samples = (index = new Map<string, string>()) => ({ root, index, exists: existsSync, typeFolders: new Set(['aligner/g']) });
  return { base, root, file, samples, log: join(base, 'out', 'intake.jsonl') };
}
const row = (scan: { path: string; sha256: string }, result: { path: string; sha256: string }, extra = {}) =>
  ({ scan, result, category: 'aligner', type: 'g', matched: true, ...extra });

describe('intake: the only writer under samples/', () => {
  it('files under the app\'s own categories', () => {
    expect([...INTAKE_CATEGORIES].sort()).toEqual([...TYPE_CATEGORIES].sort());
  });

  it('files a matched pair as <stem>.stl and <stem>-sup.stl, then removes the originals (a guarded move)', () => {
    const p = place();
    const scan = p.file('Case 12.stl', 'bare');
    const result = p.file('export_77.stl', 'supported');
    const [step] = applyIntake(planIntake([row(scan, result)], p.samples()), { log: p.log });
    expect(step!.outcome).toBe('filed');
    expect(readFileSync(join(p.root, 'aligner', 'g', 'Case 12.stl'), 'utf8')).toBe('bare');
    expect(readFileSync(join(p.root, 'aligner', 'g', 'Case 12-sup.stl'), 'utf8')).toBe('supported');
    expect(existsSync(scan.path)).toBe(false);
    expect(existsSync(result.path)).toBe(false);
    // The record names contents, never a file (patient data).
    const line = readFileSync(p.log, 'utf8');
    expect(line).toContain(scan.sha256);
    expect(line).not.toContain('Case 12');
  });

  it('skips a pair whose bytes are already filed, and refuses one whose partner differs', () => {
    const p = place();
    const scan = p.file('a.stl', 'bare');
    const result = p.file('b.stl', 'sup');
    const both = new Map([[scan.sha256, 'x'], [result.sha256, 'y']]);
    expect(planIntake([row(scan, result)], p.samples(both))[0]).toMatchObject({ action: 'skip' });
    expect(planIntake([row(scan, result)], p.samples(new Map([[scan.sha256, 'x']])))[0]).toMatchObject({ action: 'refuse', reason: expect.stringMatching(/without this partner/) });
  });

  it('refuses every row that would break a rule, each with its reason', () => {
    const p = place();
    const scan = p.file('a.stl', 'bare');
    const result = p.file('b.stl', 'sup');
    const reasons = (extra: object) => planIntake([row(scan, result, extra)], p.samples())[0]!.reason;
    expect(reasons({ category: 'nightguard' })).toMatch(/code change/);
    expect(reasons({ type: 'Bad Name' })).toMatch(/lower-case/);
    expect(reasons({ type: 'new1' })).toMatch(/does not exist yet/);
    expect(reasons({ matched: false })).toMatch(/not lined up/);
    const glb = p.file('c.glb', 'glb');
    expect(planIntake([row(glb, result)], p.samples())[0]!.reason).toMatch(/STL/);
    const supNamed = p.file('d-sup.stl', 'other');
    expect(planIntake([row(supNamed, result)], p.samples())[0]!.reason).toMatch(/ends in -sup/);
  });

  it('never overwrites: a taken name is refused in the plan, and a file that appears after the plan fails the row whole', () => {
    const p = place();
    const scan = p.file('a.stl', 'bare');
    const result = p.file('b.stl', 'sup');
    writeFileSync(join(p.root, 'aligner', 'g', 'a.stl'), 'someone else');
    expect(planIntake([row(scan, result)], p.samples())[0]!.reason).toMatch(/already has a scan with this scan's name/);

    const q = place();
    const scan2 = q.file('a.stl', 'bare');
    const result2 = q.file('b.stl', 'sup');
    const plan = planIntake([row(scan2, result2)], q.samples());
    writeFileSync(join(q.root, 'aligner', 'g', 'a-sup.stl'), 'appeared meanwhile');
    const [step] = applyIntake(plan, { log: q.log });
    expect(step!.outcome).toBe('failed');
    // The row's own first copy is taken back, the file that appeared is untouched, the originals stay.
    expect(existsSync(join(q.root, 'aligner', 'g', 'a.stl'))).toBe(false);
    expect(readFileSync(join(q.root, 'aligner', 'g', 'a-sup.stl'), 'utf8')).toBe('appeared meanwhile');
    expect(existsSync(scan2.path) && existsSync(result2.path)).toBe(true);
  });

  it('refuses two rows of one batch that would land on the same name', () => {
    const p = place();
    const one = row(p.file('a.stl', '1'), p.file('b.stl', '2'));
    mkdirSync(join(p.base, 'other'));
    const again = join(p.base, 'other', 'a.stl');
    writeFileSync(again, '3');
    const two = row({ path: again, sha256: hashFile(again) }, p.file('c.stl', '4'));
    const plan = planIntake([one, two], p.samples());
    expect(plan.map((s) => s.action)).toEqual(['file', 'refuse']);
  });

  it('never takes a file that is already inside samples/ as a source', () => {
    const p = place();
    const inside = join(p.root, 'aligner', 'g', 'x.stl');
    writeFileSync(inside, 'already a sample');
    const plan = planIntake([row({ path: inside, sha256: hashFile(inside) }, p.file('y.stl', 'sup'))], p.samples());
    expect(plan[0]).toMatchObject({ action: 'refuse', reason: expect.stringMatching(/already a sample/) });
  });

  it('creates a new type folder only when the row says so', () => {
    const p = place();
    const [step] = applyIntake(planIntake([row(p.file('a.stl', '1'), p.file('b.stl', '2'), { type: 'night', newType: true })], p.samples()), { log: p.log });
    expect(step!.outcome).toBe('filed');
    expect(existsSync(join(p.root, 'aligner', 'night', 'a-sup.stl'))).toBe(true);
  });
});
