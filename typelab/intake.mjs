// Copyright (c) Mixo Creative.

/*
 * ONE JOB: file a confirmed pair (a bare scan and its supported result) into samples/<category>/<type>/ as
 * `<stem>.stl` and `<stem>-sup.stl`. THE ONLY MODULE THAT WRITES UNDER samples/ (samples/README.md; guarded by
 * typelab/samplesBoundary.test.ts), and it only ADDS: nothing already there is overwritten, moved, renamed or deleted.
 *
 * Two parts, so the rules are tested without a disk:
 * - planIntake (pure): one decision per row - file, skip (its bytes are already filed) or refuse (with the reason).
 * - applyIntake: does what the plan says, as a GUARDED MOVE (owner, 2026-12-05: "move to the samples folder"):
 *   1. copy each file with "fail if it exists" - never over a file, even one that appeared after the plan;
 *   2. hash the copy; a copy whose bytes differ is removed (it is this call's own new file) and the row fails;
 *   3. only when BOTH files of the row are in place and checked, delete the originals - last, and one by one.
 *   A delete that fails (Windows: a viewer or antivirus holds the file) keeps that original and the row says
 *   "filed; original kept" with the reason. A failure before step 3 removes this row's own copies, so a row is either
 *   filed or untouched - never half filed. A file that came in by a browser drop was never the owner's original: it is
 *   the lab's staged copy (typelab/stagedFiles.mjs), and removing it is housekeeping, not a move.
 *
 * TRAP: the matcher reads STL only (targetPairs.mjs), so both sides must be STL - a GLB filed here would sit in the
 * samples as a pair the lab can never compare.
 * TRAP: rename is NOT used to place a file: on Windows and POSIX alike it silently replaces an existing target.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';

/** The categories a sample may be filed under: the app's (src/dentalTypes/typeFile.ts TYPE_CATEGORIES; intake.test.ts holds them equal). */
export const INTAKE_CATEGORIES = ['aligner', 'retainer', 'denture'];
/** A type folder name: what the lab and the app already accept as a type id's shape. */
export const TYPE_FOLDER = /^[a-z0-9][a-z0-9.-]*$/;
const SUP = /-sup$/i;

/** The short content id the lab shows instead of a file name (patient data): the first 10 hex of the SHA-256. */
export const contentId = (sha256) => `#${sha256.slice(0, 10)}`;
/** SHA-256 of a file's bytes. */
export const hashFile = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * @typedef {{ path: string, sha256: string, staged?: boolean }} Side  `staged`: the lab's own copy of a dropped file
 * @typedef {{ scan: Side, result: Side, category: string, type: string, newType?: boolean, matched: boolean }} IntakeRow
 * @typedef {{ action: 'file' | 'skip' | 'refuse', reason: string, row: IntakeRow,
 *   files?: { from: string, to: string, sha256: string, staged: boolean }[] }} IntakeStep
 */

/**
 * Decides every row before anything is written.
 * @param {IntakeRow[]} rows
 * @param {{ root: string, index: Map<string, string>, exists: (path: string) => boolean, typeFolders: Set<string> }} samples
 *   `index`: sha256 -> path of every file already in samples/; `typeFolders`: the `<category>/<type>` folders that exist
 * @returns {IntakeStep[]}
 */
export function planIntake(rows, { root, index, exists, typeFolders }) {
  const claimed = new Set();
  return rows.map((row) => {
    const refuse = (reason) => ({ action: 'refuse', reason, row });
    const { scan, result, category, type } = row;
    if (!INTAKE_CATEGORIES.includes(category)) return refuse(`"${category}" is not a category (${INTAKE_CATEGORIES.join(', ')}); a new category is a code change (src/components/README.md)`);
    if (!TYPE_FOLDER.test(type ?? '')) return refuse('the type folder must be lower-case letters, digits, dots or dashes');
    if (!row.newType && !typeFolders.has(`${category}/${type}`)) return refuse(`${category}/${type} does not exist yet - choose it as a new type to create it`);
    if (!row.matched) return refuse('the pair has not lined up - only a matched pair is filed');
    if (extname(scan.path).toLowerCase() !== '.stl' || extname(result.path).toLowerCase() !== '.stl') return refuse('both files must be STL: the matcher reads STL only');
    const stem = basename(scan.path, extname(scan.path));
    if (SUP.test(stem)) return refuse('the bare scan\'s own name ends in -sup, so the lab would take it for a target - rename it first');
    if (scan.sha256 === result.sha256) return refuse('the two files are the same file');
    // A file already inside samples/ is never a source: the move would delete a sample.
    const inside = (path) => resolve(path).toLowerCase().startsWith(resolve(root).toLowerCase() + sep);
    if (inside(scan.path) || inside(result.path)) return refuse('a file already inside samples/ is not filed again - it is already a sample');
    const scanAt = index.get(scan.sha256);
    const resultAt = index.get(result.sha256);
    if (scanAt && resultAt) return { action: 'skip', reason: `already in samples (${contentId(scan.sha256)})`, row };
    if (scanAt || resultAt) return refuse(`${contentId((scanAt ? scan : result).sha256)} is already in samples without this partner - file it by hand`);
    const folder = join(root, category, type);
    const files = [
      { from: scan.path, to: join(folder, `${stem}.stl`), sha256: scan.sha256, staged: Boolean(scan.staged) },
      { from: result.path, to: join(folder, `${stem}-sup.stl`), sha256: result.sha256, staged: Boolean(result.staged) },
    ];
    const taken = files.find((f) => exists(f.to) || claimed.has(f.to.toLowerCase()));
    // No file name in the sentence: refusals reach the AI (typelab/mcp/fileIds.mjs), and names are patient data.
    if (taken) return refuse(`${category}/${type} already has a ${taken === files[0] ? 'scan' : 'supported file'} with this scan's name - rename the scan first`);
    files.forEach((f) => claimed.add(f.to.toLowerCase()));
    return { action: 'file', reason: '', row, files };
  });
}

/**
 * Carries out a plan. Each step comes back with `outcome`: filed, filed with an original kept (and why), skipped,
 * refused, or failed (and why) - never silent.
 * @param {IntakeStep[]} plan
 * @param {{ log: string, now?: () => string }} options `log`: the git-ignored intake record (ids, never names)
 */
export function applyIntake(plan, { log, now = () => new Date().toISOString() }) {
  return plan.map((step) => {
    if (step.action !== 'file') return { ...step, outcome: step.action === 'skip' ? 'skipped' : 'refused' };
    const placed = [];
    try {
      for (const file of step.files) {
        mkdirSync(dirname(file.to), { recursive: true });
        copyFileSync(file.from, file.to, constants.COPYFILE_EXCL);
        placed.push(file.to);
        if (hashFile(file.to) !== file.sha256) throw new Error(`the copy of ${contentId(file.sha256)} does not match its original`);
      }
    } catch (error) {
      // This row's own new files only: nothing that was in samples/ before this call is touched.
      for (const path of placed) rmSync(path, { force: true });
      return { ...step, outcome: 'failed', reason: `not filed: ${error.code === 'EEXIST' ? 'a file with that name appeared meanwhile' : error.message}` };
    }
    const kept = [];
    for (const file of step.files) {
      try { unlinkSync(file.from); } catch (error) { if (!file.staged && existsSync(file.from)) kept.push(error.code ?? error.message); }
    }
    mkdirSync(dirname(log), { recursive: true });
    appendFileSync(log, `${JSON.stringify({ at: now(), category: step.row.category, type: step.row.type,
      scan: step.files[0].sha256, result: step.files[1].sha256, originals: kept.length ? 'kept' : 'removed' })}\n`);
    return kept.length
      ? { ...step, outcome: 'filed', reason: `filed; an original could not be removed (${kept.join(', ')}) and is kept where it was` }
      : { ...step, outcome: 'filed', reason: '' };
  });
}
