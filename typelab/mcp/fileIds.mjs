// Copyright (c) Mixo Creative.

/*
 * ONE JOB: the AI names a scan by its content id, never by its file name (scan names are patient data; owner rule,
 * samples/README.md). The AI hands paths in once (`add_files`); from then on every tool takes and gives ids, and
 * every answer from the lab passes through `scrub` before the AI reads it.
 *
 * What `scrub` changes in an answer, anywhere in it:
 * - a path this registry knows -> its id; any other absolute path -> "(a file on this machine)";
 * - a scan file name inside a sentence (a refusal such as "already has a file named Case 12.stl") -> "(a file)".
 * Kept as they are: paths under typelab/output/review-cache/ (NOT all of output/: the intake holding folder keeps dropped files under their own names) and names like case-001.glb - the lab's own results, which is where a
 * print file is handed back - and everything that is not a string. TRAP: a lab answer that carries a bare URL path
 * ('/cache/<key>/') reads as an absolute POSIX path here; the tools hand URLs on whole (http://127.0.0.1:...).
 *
 * LIMIT: an UNKNOWN name with spaces inside a sentence loses only its last word ("Jane Doe.stl" -> "Jane (a file)"),
 * because nothing marks where such a name starts. So the lab's own messages never put a file name in a sentence
 * (intake.mjs says "a file with that name"); this catches what slips through, it is not the rule.
 * TRAP: this is a seat belt, not a vault. The AI chose the paths it added, and an AI with its own shell can list any
 * folder. The rule it enforces is that the LAB never volunteers a name the AI did not already hold.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve, sep } from 'node:path';

const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;
const SCAN_NAME = /[^\s"'`()\\/]+\.(?:stl|glb|gltf)\b/gi;
// The lab's own result names (case-001.glb, case-001-print.stl): never a patient's.
const LAB_NAME = /^case-\d+[\w.-]*$/i;

/** @param {{ resultsDir: string }} options the lab run cache (typelab/output/review-cache): its paths name runs, not patients */
export function createFileIds({ resultsDir }) {
  const byId = new Map();
  const byPath = new Map();
  const output = resolve(resultsDir).toLowerCase() + sep;
  const isLabOutput = (path) => resolve(path).toLowerCase().startsWith(output);

  /** Registers a file on this machine; answers its id, or why it cannot be used. */
  function add(path) {
    if (typeof path !== 'string' || !ABSOLUTE.test(path)) return { error: 'give the whole path of the file' };
    const at = resolve(path);
    if (!existsSync(at) || !statSync(at).isFile()) return { error: 'no file at that path' };
    if (!/\.(stl|glb|gltf)$/i.test(at)) return { error: 'not a scan file (STL, GLB or glTF)' };
    const id = `#${createHash('sha256').update(readFileSync(at)).digest('hex').slice(0, 10)}`;
    byId.set(id, at);
    byPath.set(at.toLowerCase(), id);
    return { id, bytes: statSync(at).size, supported: /-sup\.[^.]+$/i.test(at) };
  }

  /** The path behind an id this session added, or undefined. */
  const pathOf = (id) => byId.get(String(id));

  /** Records the path the lab already holds for an id (a staged copy, a filed sample), so later answers name it by id. */
  function remember(id, path) { byId.set(id, path); byPath.set(resolve(path).toLowerCase(), id); }

  function scrubText(text) {
    if (ABSOLUTE.test(text)) {
      if (isLabOutput(text)) return text;
      return byPath.get(resolve(text).toLowerCase()) ?? '(a file on this machine)';
    }
    // Known names first and whole, so a name with spaces in it goes as one piece.
    let out = text;
    for (const [path, id] of byPath) {
      const name = basename(path);
      const at = out.toLowerCase().indexOf(name);
      if (at >= 0) out = out.slice(0, at) + id + out.slice(at + name.length);
    }
    return out.replace(SCAN_NAME, (name) => (LAB_NAME.test(name) ? name : '(a file)'));
  }

  /** A copy of `value` with no file name or path the AI was not given as an id. */
  function scrub(value) {
    if (typeof value === 'string') return scrubText(value);
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
    return value;
  }

  return { add, pathOf, remember, scrub };
}
