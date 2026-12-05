import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileIds } from './fileIds.mjs';

function place() {
  const base = mkdtempSync(join(tmpdir(), 'file-ids-'));
  const output = join(base, 'output');
  mkdirSync(output);
  const scan = join(base, 'Jane Doe upper.stl');
  writeFileSync(scan, 'bytes');
  return { base, output, scan, ids: createFileIds({ resultsDir: join(output, 'review-cache') }) };
}

describe('the AI sees content ids, never file names (fileIds)', () => {
  it('adds a scan by path and answers an id it can be found by', () => {
    const p = place();
    const added = p.ids.add(p.scan) as { id: string };
    expect(added.id).toMatch(/^#[0-9a-f]{10}$/);
    expect(p.ids.pathOf(added.id)).toBe(p.scan);
    expect(p.ids.add(join(p.base, 'none.stl'))).toMatchObject({ error: expect.any(String) });
    expect(p.ids.add('relative.stl')).toMatchObject({ error: expect.any(String) });
  });

  it('scrubs paths and names out of a lab answer, keeping the lab\'s own results', () => {
    const p = place();
    const { id } = p.ids.add(p.scan) as { id: string };
    const answer = {
      rows: [{ scan: p.scan, other: join(p.base, 'Someone Else.stl'), reason: 'aligner/g already has a file named Jane Doe upper.stl - rename', glb: 'case-001.glb' }],
      print: join(p.output, 'review-cache', 'k', 'case-001-print.stl'),
      count: 3,
    };
    const clean = p.ids.scrub(answer);
    expect(clean.rows[0]).toEqual({ scan: id, other: '(a file on this machine)', reason: `aligner/g already has a file named ${id} - rename`, glb: 'case-001.glb' });
    expect(clean.print).toBe(answer.print);
    // The holding folder is lab output too, but keeps dropped files under their own names.
    expect(p.ids.scrub(join(p.output, 'intake-staging', 'scan', 'John Roe.stl'))).toBe('(a file on this machine)');
    expect(clean.count).toBe(3);
    expect(p.ids.scrub({ note: 'see JANE DOE UPPER.STL and Other.glb' })).toEqual({ note: `see ${id} and (a file)` });
  });
});
