// Copyright (c) Mixo Creative.

import type { SurfacePath } from '../../core/surfacePath/path';

/*
 * A RIM OF SEVERAL LINES: closed loops and open lines, each with its role (docs/EDIT-WORKFLOW-PLAN.md 7a, round 12 -
 * Fable and Codex agree). The owner's report: a shape with a hole has more than one rim, and drawing should allow open
 * lines and several of them. This module is the list and its rules, pure, so every rule is tested without a scene.
 *
 * THE DECISIONS IT CARRIES:
 * - Every edit returns a NEW WHOLE LIST, which the host stores as ONE scene command, so the app's own undo undoes any
 *   edit to any line and no per-line history is needed.
 * - WHICH LINE IS BEING DRAWN is not here: it is drawing state in the hook, not history (`clampActive` keeps it valid
 *   after an undo shortens the list).
 * - A ROLE IS WRITTEN, NEVER RE-DERIVED. An open line is always `open`; closing one gives it `outer` if no other line is
 *   the outer, else `hole`; after that it changes only when the operator changes it (`setRole`). So deleting the outer
 *   loop does NOT promote a hole to outer behind the operator's back (Fable's condition) - the rim then has no outer,
 *   which Done refuses by name.
 * - An old project's single path loads as a one-line list (`draftFromPath`).
 *
 * NOT WIRED YET: the scene still stores one path (`PrintUnit.rimDraft`). Wiring waits so this commit cannot reload a
 * running review; see the plan's 7a status.
 */

export type RimLineRole = 'outer' | 'hole' | 'open';

export interface RimLine {
  readonly path: SurfacePath;
  readonly role: RimLineRole;
}

export type RimLines = readonly RimLine[];

/** The role a closed line is given when it closes: the outer if no other line is, else a hole. */
function closedRole(lines: RimLines, except: number): 'outer' | 'hole' {
  return lines.some((line, at) => at !== except && line.role === 'outer') ? 'hole' : 'outer';
}

/** An old project's one path - or none - as a list. A closed path is the outer; an open one is open. */
export function draftFromPath(path: SurfacePath | undefined): RimLines {
  if (!path || path.anchors.length === 0) return [];
  return [{ path, role: path.closed ? 'outer' : 'open' }];
}

/** A new line at the end; its index is the new active line. */
export function addLine(lines: RimLines, path: SurfacePath): { lines: RimLines; at: number } {
  const role: RimLineRole = path.closed ? closedRole(lines, lines.length) : 'open';
  return { lines: [...lines, { path, role }], at: lines.length };
}

/**
 * Line `at` becomes `path`. Its role is KEPT, except where the path itself changes kind: a line that closes takes a
 * closed role (`closedRole`), and a line that opens becomes `open`. Undefined for an index that is not a line.
 */
export function setLine(lines: RimLines, at: number, path: SurfacePath): RimLines | undefined {
  const line = lines[at];
  if (!line) return undefined;
  const role: RimLineRole = !path.closed ? 'open' : line.role === 'open' ? closedRole(lines, at) : line.role;
  return lines.map((each, k) => (k === at ? { path, role } : each));
}

/** Line `at` taken out. The others keep their roles - nothing is promoted. */
export function removeLine(lines: RimLines, at: number): RimLines | undefined {
  return lines[at] ? lines.filter((_, k) => k !== at) : undefined;
}

/**
 * The operator's choice of role for a CLOSED line: outer or hole. Undefined - refused - for an open line (it can only
 * be open) or for `open` on a closed one (opening is an edit of the path, `setLine`). Choosing outer makes the line
 * that was the outer a hole, so there is never more than one outer.
 */
export function setRole(lines: RimLines, at: number, role: 'outer' | 'hole'): RimLines | undefined {
  const line = lines[at];
  if (!line || !line.path.closed) return undefined;
  return lines.map((each, k) => (k === at ? { ...each, role }
    : role === 'outer' && each.role === 'outer' ? { ...each, role: 'hole' as const } : each));
}

/** The active line kept inside the list after an undo or a delete changed its length; undefined for an empty list. */
export function clampActive(lines: RimLines, active: number | undefined): number | undefined {
  if (lines.length === 0) return undefined;
  if (active === undefined || !Number.isInteger(active)) return lines.length - 1;
  return Math.min(Math.max(active, 0), lines.length - 1);
}

/** Why the lines cannot be a rim yet, or undefined: there must be exactly one outer loop. */
export function linesProblem(lines: RimLines): 'no-outer' | undefined {
  return lines.some((line) => line.role === 'outer') ? undefined : 'no-outer';
}
