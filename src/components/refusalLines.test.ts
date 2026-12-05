import { describe, expect, it } from 'vitest';

/*
 * A press the app refuses says so (cia invariant I4). Source-text guards: both hooks need a worker and a file picker to
 * run, and the defect each guards was a RETURN with no line, which the source shows directly.
 */
const SOURCES = import.meta.glob<string>(['./useExport.ts', './useProjectFile.ts'], { query: '?raw', import: 'default', eager: true });

describe('a refused press says why', () => {
  it('an empty denture export is refused through the gate, not a bare status line (cia MD-02)', () => {
    // The denture branch only: the same sentence is right on the two paths where no export was asked of anything.
    const exporter = SOURCES['./useExport.ts']!;
    const from = exporter.indexOf('const outcome = await dentureExport(');
    const branch = exporter.slice(from, exporter.indexOf('} else {', from));
    expect(branch).not.toContain("setStatus('Nothing to export for this mode.')");
    expect(branch).toContain("refusal = { reason: 'nothing-built'");
  });

  it('Save during an open says to wait (cia MD-03)', () => {
    const file = SOURCES['./useProjectFile.ts']!;
    const save = file.slice(file.indexOf('const saveProject = useCallback('));
    expect(save).toContain("if (busy.current) return setStatusMessage({ key: 'Wait for the open to finish, then save.' });");
  });
});
