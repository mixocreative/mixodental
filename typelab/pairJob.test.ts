import { describe, expect, it } from 'vitest';
import { createPairJob, REFUSAL_ADVICE } from './pairJob.mjs';

/** A matcher that answers what the test says, and counts how many runs were going at once. */
function fakeMatcher(answers: Record<string, object>) {
  let going = 0;
  let most = 0;
  const stops: string[] = [];
  const match = (scan: string) => {
    going += 1;
    most = Math.max(most, going);
    let finish: (value: object) => void = () => undefined;
    const promise = new Promise<object>((done) => { finish = done; });
    setTimeout(() => { going -= 1; finish(answers[scan]!); }, 5);
    return { promise, stop: () => { stops.push(scan); } };
  };
  return { match, most: () => most, stops };
}
const hash = (path: string) => path.replace(/\W/g, '').padEnd(16, '0');
const settle = async (job: ReturnType<typeof createPairJob>) => { while ((job.status() as { running?: boolean }).running) await new Promise((r) => setTimeout(r, 2)); };

describe('lining up confirmed pairs in the background (pairJob)', () => {
  it('ends every row in a named state, one row at a time', async () => {
    const m = fakeMatcher({
      'a.stl': { status: 'ok', rms_mm: 0.04, contacts: [1, 2, 3], moved: 'turned', path: 'x' },
      'b.stl': { status: 'failed', reason: 'gap 1.8 mm above 0.5 mm', path: 'y' },
      'c.stl': { status: 'failed', reason: 'the target matcher did not run (python)', path: null },
    });
    const job = createPairJob({ match: m.match as never, hash });
    expect(job.start([{ scan: 'a.stl', result: 'a-r.stl' }, { scan: 'b.stl', result: 'b-r.stl' }, { scan: 'c.stl', result: 'c-r.stl' }])).toEqual({ ok: true });
    await settle(job);
    const rows = (job.status() as { rows: { state: string; reason: string; tips?: number; gapMm?: number }[] }).rows;
    expect(rows.map((r) => r.state)).toEqual(['matched', 'refused', 'failed']);
    expect(rows[0]).toMatchObject({ gapMm: 0.04, tips: 3 });
    expect(rows[1]!.reason).toContain('gap 1.8 mm');
    expect(rows[1]!.reason).toContain(REFUSAL_ADVICE);
    expect(m.most()).toBe(1);
  });

  it('refuses a second start while one runs, and an empty one', () => {
    const m = fakeMatcher({ 'a.stl': { status: 'ok', path: 'x' } });
    const job = createPairJob({ match: m.match as never, hash });
    expect(job.start([])).toMatchObject({ error: expect.stringMatching(/no pairs/) });
    job.start([{ scan: 'a.stl', result: 'b.stl' }]);
    expect(job.start([{ scan: 'a.stl', result: 'b.stl' }])).toMatchObject({ error: expect.stringMatching(/already running/) });
  });

  it('stop ends the running match and marks the rest stopped', async () => {
    const m = fakeMatcher({ 'a.stl': { status: 'failed', reason: 'stopped', path: null }, 'b.stl': { status: 'ok', path: 'x' } });
    const job = createPairJob({ match: m.match as never, hash });
    job.start([{ scan: 'a.stl', result: 'ar.stl' }, { scan: 'b.stl', result: 'br.stl' }]);
    await new Promise((r) => setTimeout(r, 1));
    expect(job.stop()).toEqual({ stopped: true });
    await settle(job);
    expect((job.status() as { rows: { state: string }[] }).rows.map((r) => r.state)).toEqual(['stopped', 'stopped']);
    expect(m.stops).toEqual(['a.stl']);
  });
});
