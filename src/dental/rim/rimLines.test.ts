import { describe, expect, it } from 'vitest';
import type { SurfacePath } from '../../core/surfacePath/path';
import { addLine, clampActive, draftFromPath, linesProblem, removeLine, setLine, setRole } from './rimLines';

const anchor = (x: number) => ({ position: [x, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] });
const loop: SurfacePath = { anchors: [anchor(0), anchor(1), anchor(2)], closed: true };
const line: SurfacePath = { anchors: [anchor(0), anchor(1)], closed: false };

describe('rimLines', () => {
  it('loads an old single path as one line, closed = outer, open = open, none = empty', () => {
    expect(draftFromPath(loop)).toEqual([{ path: loop, role: 'outer' }]);
    expect(draftFromPath(line)).toEqual([{ path: line, role: 'open' }]);
    expect(draftFromPath(undefined)).toEqual([]);
  });

  it('gives the first closed loop outer and later ones hole; an open line is open', () => {
    let lines = addLine([], loop).lines;
    lines = addLine(lines, loop).lines;
    const added = addLine(lines, line);
    expect(added.lines.map((each) => each.role)).toEqual(['outer', 'hole', 'open']);
    expect(added.at).toBe(2);
  });

  it('a line that closes takes a closed role, one that opens becomes open, otherwise the role is kept', () => {
    const lines = [{ path: loop, role: 'outer' as const }, { path: line, role: 'open' as const }];
    expect(setLine(lines, 1, loop)?.[1]?.role).toBe('hole');
    expect(setLine(lines, 0, line)?.[0]?.role).toBe('open');
    const holeMoved = setLine([{ path: loop, role: 'outer' }, { path: loop, role: 'hole' }], 1, loop);
    expect(holeMoved?.[1]?.role).toBe('hole');
    expect(setLine(lines, 5, loop)).toBeUndefined();
  });

  it('deleting the outer promotes nothing, and the rim then names its missing outer', () => {
    const lines = removeLine([{ path: loop, role: 'outer' }, { path: loop, role: 'hole' }], 0)!;
    expect(lines.map((each) => each.role)).toEqual(['hole']);
    expect(linesProblem(lines)).toBe('no-outer');
  });

  it('choosing outer demotes the old outer; an open line cannot be given a closed role', () => {
    const lines = [{ path: loop, role: 'outer' as const }, { path: loop, role: 'hole' as const }, { path: line, role: 'open' as const }];
    expect(setRole(lines, 1, 'outer')?.map((each) => each.role)).toEqual(['hole', 'outer', 'open']);
    expect(setRole(lines, 2, 'hole')).toBeUndefined();
  });

  it('keeps the active line inside the list after an undo shortens it', () => {
    const two = [{ path: loop, role: 'outer' as const }, { path: line, role: 'open' as const }];
    expect(clampActive(two, 5)).toBe(1);
    expect(clampActive(two, undefined)).toBe(1);
    expect(clampActive([], 0)).toBeUndefined();
  });
});
