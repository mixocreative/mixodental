#!/usr/bin/env node
/*
 * Typechecks EACH commit not yet on the upstream, not only the tip, so a pushed history has no commit that fails
 * `tsc` alone (round 42 pushed three: files carrying two steps' hunks were committed whole). Usage:
 *   node scripts/commits-check.mjs [range]      default range: @{u}..HEAD
 *
 * HOW: each commit's typechecked tree is extracted with `git archive` into typelab/output/commits-check/<sha>
 * (git-ignored), and `tsc --noEmit` runs there. TRAP: an extracted tree typechecks with errors the real checkout does
 * not have (it sits under typelab/output, so a few paths resolve differently), so a commit is judged against the
 * TIP's extracted run: only errors the tip does not have count. The tip itself is `npm run build`'s job.
 * TRAP 2: the copies are deleted at the end; left behind, vitest picks up their test files (it did, round 40).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const range = process.argv[2] ?? '@{u}..HEAD';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const work = join(root, 'typelab', 'output', 'commits-check');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
// What tsconfig.json includes, plus the files those import from outside it.
const paths = ['tsconfig.json', 'vite.config.ts', 'src', 'vendor/mixo-geocore/host', 'vendor/mixo-geocore/editing',
  'vendor/mixo-geocore/pkg-browser', 'typelab/nodeEditor', 'scripts/dental-region-review', 'scripts/test-support'];

/** The set of `file: error TSxxxx: message` lines (positions dropped, so a shifted line is not a new error). */
function errorsAt(sha) {
  const dir = join(work, sha);
  mkdirSync(dir, { recursive: true });
  const tar = spawnSync('git', ['archive', '--format=tar', sha, ...paths.filter((p) => git('ls-tree', '--name-only', sha, p))], { cwd: root, maxBuffer: 1 << 30 });
  if (tar.status !== 0) throw new Error(`git archive ${sha}: ${tar.stderr}`);
  // cwd, not `-C <dir>`: Git for Windows' tar reads the backslashes of a Windows path as escapes.
  execFileSync('tar', ['-x'], { cwd: dir, input: tar.stdout });
  const run = spawnSync(process.execPath, [tsc, '--noEmit', '-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  return new Set(run.stdout.split('\n').filter((l) => l.includes('error TS')).map((l) => l.replace(/\(\d+,\d+\)/, '').trim()));
}

const commits = git('rev-list', '--reverse', range).split('\n').filter(Boolean);
if (commits.length === 0) {
  console.log(`commits-check: no commits in ${range}`);
  process.exit(0);
}
rmSync(work, { recursive: true, force: true });
let failed = 0;
try {
  const tip = errorsAt(commits.at(-1));
  for (const sha of commits.slice(0, -1)) {
    const extra = [...errorsAt(sha)].filter((e) => !tip.has(e));
    const subject = git('log', '-1', '--format=%h %s', sha);
    if (extra.length === 0) console.log(`ok    ${subject}`);
    else {
      failed += 1;
      console.log(`FAIL  ${subject}: ${extra.length} error(s) the tip does not have`);
      for (const e of extra.slice(0, 5)) console.log(`        ${e.slice(0, 200)}`);
    }
  }
  console.log(`ok    ${git('log', '-1', '--format=%h %s', commits.at(-1))} (the tip: npm run build checks it)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(failed ? `commits-check: ${failed} of ${commits.length} commits fail tsc alone` : `commits-check: all ${commits.length} typecheck`);
process.exit(failed ? 1 : 0);
