import { describe, expect, it } from 'vitest';
import { awaitsFirstPress, stageMarks, type CardFacts } from './stageMarks';

const base: CardFacts = {
  detected: undefined, superseded: false, kind: 'aligner', named: true,
  autoGen: undefined, hasArea: false, built: false, reviewed: false,
};
const states = (facts: Partial<CardFacts>) => {
  const marks = stageMarks({ ...base, ...facts });
  return marks ? [marks.angle.state, marks.area.state, marks.supports.state] : undefined;
};

describe('the three stage marks on a card', () => {
  it('say nothing on a card where nothing has run - a quiet card has no strip', () => {
    expect(states({ named: false })).toBeUndefined();
    expect(states({ detected: { kind: 'waiting' } })).toBeUndefined();
    expect(states({ detected: { kind: 'running' } })).toBeUndefined();
  });

  it('pass the angle once the check agrees with itself, and leave the rest not yet', () => {
    expect(states({ detected: { kind: 'oriented', turned: true } })).toEqual(['pass', 'none', 'none']);
  });

  it('pass a cleaned mesh with its line, so the card says the file was changed (round 33)', () => {
    expect(stageMarks({ ...base, detected: { kind: 'oriented', turned: true } })?.angle.reason).toBeUndefined();
    expect(stageMarks({ ...base, detected: { kind: 'oriented', turned: true, cleaned: 2 } })?.angle)
      .toEqual({ state: 'pass', reason: { key: 'Turned upright after removing zero-area triangles from the mesh ({n}).', vars: { n: 2 } } });
  });

  it('warn on a doubt, fail on an unusable mesh or a check that could not run, each with its reason', () => {
    const doubt = stageMarks({ ...base, detected: { kind: 'check', doubts: ['pose'] } });
    expect(doubt?.angle.state).toBe('warn');
    expect(doubt?.angle.reason).toBeDefined();
    expect(states({ detected: { kind: 'check', doubts: ['mesh'] } })).toEqual(['fail', 'none', 'none']);
    // No rim is the RIM mark's to say since round 38, not the angle's.
    expect(states({ detected: { kind: 'no-rim' } })).toEqual(['none', 'none', 'none']);
    expect(states({ detected: { kind: 'failed' } })).toEqual(['fail', 'none', 'none']);
  });

  describe('the Rim mark (round 38)', () => {
    const rim = (facts: Partial<CardFacts>) => stageMarks({ ...base, ...facts })?.rim;
    it('warns, with detection\'s own sentence, when no rim was found', () => {
      expect(rim({ detected: { kind: 'no-rim' } })?.state).toBe('warn');
      expect(rim({ detected: { kind: 'no-rim' } })?.reason).toBeDefined();
    });
    it('passes once a rim was found - it oriented, or it ran with a doubt about the pose - or later work exists', () => {
      expect(rim({ detected: { kind: 'oriented', turned: false } })?.state).toBe('pass');
      expect(rim({ detected: { kind: 'check', doubts: ['pose'] } })?.state).toBe('pass');
      expect(rim({ hasArea: true })?.state).toBe('pass');
    });
    it('says nothing while the check could not run - nothing is known about the rim', () => {
      expect(rim({ detected: { kind: 'failed' } })?.state).toBe('none');
    });
    it('takes an Auto-gen run that stopped for want of a rim', () => {
      const marks = stageMarks({ ...base, autoGen: { kind: 'stopped', stop: { at: 'orient', because: 'no-rim' } } as never });
      expect(marks?.rim.state).toBe('warn');
      expect(marks?.angle.state).toBe('none');
    });
    it('is never a denture\'s: its rim comes after its print angle, and its no-rim stays the angle\'s', () => {
      expect(rim({ kind: 'denture', hasArea: true })?.state).toBe('none');
      const denture = stageMarks({ ...base, kind: 'denture', autoGen: { kind: 'stopped', stop: { at: 'orient', because: 'no-rim' } } as never });
      expect(denture?.angle.state).toBe('warn');
    });
  });

  it('treat later work as proof the earlier stages passed', () => {
    expect(states({ hasArea: true })).toEqual(['pass', 'pass', 'none']);
    expect(states({ hasArea: true, built: true, reviewed: true })).toEqual(['pass', 'pass', 'pass']);
  });

  it('hide the strip while the card’s own run is queued or running - the picture says so', () => {
    expect(states({ detected: { kind: 'oriented', turned: false }, autoGen: { kind: 'running' } })).toBeUndefined();
    expect(states({ detected: { kind: 'oriented', turned: false }, autoGen: { kind: 'queued' } })).toBeUndefined();
  });

  it('flag supports Auto-gen built that nobody has looked at, and the run’s angle doubt', () => {
    const done = { kind: 'done', tips: 94 } as const;
    expect(states({ hasArea: true, built: true, autoGen: done })).toEqual(['pass', 'pass', 'warn']);
    expect(states({ hasArea: true, built: true, reviewed: true, autoGen: { ...done, angleCheck: 'none-held' } }))
      .toEqual(['warn', 'pass', 'pass']);
  });

  it('put a stopped run’s reason on the stage it stopped at', () => {
    const at = (stop: object) => states({ detected: { kind: 'oriented', turned: false }, autoGen: { kind: 'stopped', stop } as never });
    expect(at({ at: 'area', because: 'no-area' })).toEqual(['pass', 'warn', 'none']);
    expect(at({ at: 'area', because: 'failed' })).toEqual(['pass', 'fail', 'none']);
    expect(at({ at: 'supports', because: 'no-tips' })).toEqual(['pass', 'none', 'warn']);
    expect(at({ at: 'orient', because: 'failed' })).toEqual(['fail', 'none', 'none']);
  });

  it('give an "Any model" card two stages - laid flat, supported - and never an area', () => {
    expect(states({ named: false, anyModel: 'any' })).toBeUndefined();
    expect(states({ named: false, anyModel: 'flat' })).toEqual(['pass', 'none', 'none']);
    expect(states({ named: false, anyModel: 'flat', built: true })).toEqual(['pass', 'none', 'pass']);
    // Supports on a model never laid flat (turned by hand in the editor) still count as stood.
    expect(states({ named: false, anyModel: 'any', built: true })).toEqual(['pass', 'none', 'pass']);
  });

  it('call a named denture "needs orienting": it is never batch-checked, so the honest mark is to do', () => {
    expect(states({ kind: 'denture' })).toEqual(['warn', 'none', 'none']);
  });

  it('never call a BUILT denture "needs orienting": its supports need that step done (UX sweep D3)', () => {
    expect(states({ kind: 'denture', built: true })?.[0]).not.toBe('warn');
  });
});

describe('a card waiting for its first press', () => {
  it('is one Auto-gen may run on, with nothing run and no work on it', () => {
    expect(awaitsFirstPress({ autoGenReady: true, ran: false, worked: false })).toBe(true);
  });
  it('is not one Auto-gen may not run on: its marks are what says why', () => {
    expect(awaitsFirstPress({ autoGenReady: false, ran: false, worked: false })).toBe(false);
  });
  it('is not one that ran or carries work', () => {
    expect(awaitsFirstPress({ autoGenReady: true, ran: true, worked: false })).toBe(false);
    expect(awaitsFirstPress({ autoGenReady: true, ran: false, worked: true })).toBe(false);
  });
});
