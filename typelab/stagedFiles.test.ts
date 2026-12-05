import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { clearStaged, listStaged, MAX_FILE_BYTES, safeName, stageUpload } from './stagedFiles.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'staged-'));

describe('the holding folder for dropped files (stagedFiles)', () => {
  it('keeps a dropped file under its own name, on its side, and lists it', async () => {
    const at = dir();
    const kept = await stageUpload(Readable.from([Buffer.from('solid x')]), { dir: at, side: 'scan', name: 'Case 1.stl' });
    expect(kept).toEqual({ path: join(at, 'scan', 'Case 1.stl') });
    expect(listStaged(at)).toEqual({ scan: [join(at, 'scan', 'Case 1.stl')], result: [] });
  });

  it('never writes outside the folder, whatever the name says', async () => {
    expect(safeName('../../evil.stl')).toBe('evil.stl');
    expect(safeName('C:\\Users\\x\\scan.stl')).toBe('scan.stl');
    expect(safeName('..')).toBe('dropped.stl');
    const at = dir();
    const kept = await stageUpload(Readable.from([Buffer.from('x')]), { dir: at, side: 'result', name: '../../../evil.stl' });
    expect(kept).toEqual({ path: join(at, 'result', 'evil.stl') });
  });

  it('keeps two drops of one name as two files', async () => {
    const at = dir();
    await stageUpload(Readable.from([Buffer.from('a')]), { dir: at, side: 'scan', name: 'x.stl' });
    const second = await stageUpload(Readable.from([Buffer.from('b')]), { dir: at, side: 'scan', name: 'x.stl' });
    expect(second).toEqual({ path: join(at, 'scan', 'x (2).stl') });
    expect(readFileSync(join(at, 'scan', 'x.stl'), 'utf8')).toBe('a');
  });

  it('refuses a file over the limit and leaves no part behind', async () => {
    const at = dir();
    expect(await stageUpload(Readable.from([]), { dir: at, side: 'scan', name: 'big.stl', declaredBytes: MAX_FILE_BYTES + 1 })).toMatchObject({ code: 413 });
    const chunk = Buffer.alloc(64 * 1024 * 1024);
    const tooBig = Readable.from((function* () { for (let k = 0; k < 5; k += 1) yield chunk; })());
    expect(await stageUpload(tooBig, { dir: at, side: 'scan', name: 'big.stl' })).toMatchObject({ code: 413 });
    expect(readdirSync(join(at, 'scan'))).toEqual([]);
  });

  it('refuses an empty file and an unknown side', async () => {
    const at = dir();
    expect(await stageUpload(Readable.from([]), { dir: at, side: 'scan', name: 'e.stl' })).toMatchObject({ code: 400, error: expect.stringMatching(/empty/) });
    expect(await stageUpload(Readable.from([Buffer.from('x')]), { dir: at, side: 'other', name: 'e.stl' })).toMatchObject({ code: 400 });
  });

  it('Clear empties everything', async () => {
    const at = dir();
    await stageUpload(Readable.from([Buffer.from('a')]), { dir: at, side: 'scan', name: 'x.stl' });
    clearStaged(at);
    expect(listStaged(at)).toEqual({ scan: [], result: [] });
    expect(existsSync(at)).toBe(true);
  });
});
