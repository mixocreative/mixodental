// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the holding folder for files DROPPED on the lab page. A browser drop gives the page a file's bytes, never
 * its path on disk, so the server cannot read it where it is (the lab's rule for picked files); the page streams the
 * bytes here instead, and the compare pane works on these copies. Files chosen in the system dialog, a pasted path or a
 * path an AI was given are read where they are and never come here.
 *
 * A holding area, not a library (patient data): emptied when the server starts, by Clear, and file by file once a
 * pair is filed (intake.mjs removes its staged sources). It lives under typelab/output/ (git-ignored).
 *
 * Limits, each refused with its reason and never leaving half a file: one file at most MAX_FILE_BYTES, the folder at
 * most MAX_TOTAL_BYTES. A name is reduced to its last part, so "../../x.stl" cannot write outside the folder.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

export const MAX_FILE_BYTES = 300 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 5 * 1024 * 1024 * 1024;
export const SIDES = ['scan', 'result'];

/** The file name a drop may be kept under: its last part, no control characters, never empty. */
export function safeName(name) {
  const last = basename(String(name ?? '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  return last === '' || last === '.' || last === '..' ? 'dropped.stl' : last;
}

/** Every staged file, by side: { scan: [path...], result: [path...] }. */
export function listStaged(dir) {
  return Object.fromEntries(SIDES.map((side) => {
    const at = join(dir, side);
    return [side, existsSync(at) ? readdirSync(at).filter((n) => !n.endsWith('.part')).sort().map((n) => join(at, n)) : []];
  }));
}

/** Bytes held now. */
function stagedBytes(dir) {
  return SIDES.flatMap((side) => listStaged(dir)[side]).reduce((sum, path) => sum + statSync(path).size, 0);
}

/** Empties the holding folder (start, Clear). */
export function clearStaged(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

/**
 * Streams one dropped file into `dir/<side>/`. A name already held gets " (2)", " (3)"... - two drops of files with
 * the same name are two files. Written as `<name>.part`, renamed when whole (renaming onto a name this function just
 * found free), so a cut-off upload is never listed.
 * @returns {Promise<{ path: string } | { error: string, code: number }>}
 */
export function stageUpload(stream, { dir, side, name, declaredBytes }) {
  if (!SIDES.includes(side)) return Promise.resolve({ error: `side must be ${SIDES.join(' or ')}`, code: 400 });
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_FILE_BYTES) return Promise.resolve({ error: `the file is over ${MAX_FILE_BYTES / 1024 / 1024} MB`, code: 413 });
  const room = MAX_TOTAL_BYTES - stagedBytes(dir);
  const at = join(dir, side);
  mkdirSync(at, { recursive: true });
  const wanted = safeName(name);
  const stem = wanted.slice(0, wanted.length - extname(wanted).length);
  let target = join(at, wanted);
  for (let n = 2; existsSync(target); n += 1) target = join(at, `${stem} (${n})${extname(wanted)}`);
  const part = `${target}.part`;
  return new Promise((done) => {
    let bytes = 0;
    let failed = null;
    const out = createWriteStream(part, { flags: 'wx' });
    const fail = (error, code) => {
      if (failed) return;
      failed = { error, code };
      stream.unpipe?.(out);
      stream.resume?.();
      out.destroy();
      rmSync(part, { force: true });
      done(failed);
    };
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_FILE_BYTES) fail(`the file is over ${MAX_FILE_BYTES / 1024 / 1024} MB`, 413);
      else if (bytes > room) fail('the holding folder is full (5 GB) - file or clear what is there first', 507);
    });
    stream.on('error', (error) => fail(`the upload broke off: ${error.message}`, 400));
    out.on('error', (error) => fail(`the file could not be kept: ${error.message}`, 500));
    out.on('finish', () => {
      if (failed) return;
      if (bytes === 0) { rmSync(part, { force: true }); done({ error: 'the file is empty', code: 400 }); return; }
      try {
        // Renaming onto a name found free a moment ago, inside the lab's own folder: nothing of the owner's is there.
        renameSync(part, target);
        done({ path: target });
      } catch (error) {
        rmSync(part, { force: true });
        done({ error: `the file could not be kept: ${error.message}`, code: 500 });
      }
    });
    stream.pipe(out);
  });
}
