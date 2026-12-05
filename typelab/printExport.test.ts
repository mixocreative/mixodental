import { describe, expect, it } from 'vitest';
import { lowestZ, printStl } from './printExport';

/** One triangle with its corners at these heights (web y). */
const tri = (y0: number, y1: number, y2: number) => ({
  positions: new Float32Array([0, y0, 0, 1, y1, 0, 0, y2, 1]),
  indices: new Uint32Array([0, 1, 2]),
});
const still = { position: [0, 0, 0], rotation: [0, 0, 0] };

describe('the printable STL of a lab result (printExport)', () => {
  it('writes the model and its supports on the plate, through the engine\'s own encoder', () => {
    const made = printStl(tri(2, 3, 2), tri(0, 2, 2), still);
    expect('bytes' in made).toBe(true);
    if (!('bytes' in made)) return;
    expect(made.triangles).toBe(2);
    expect(new DataView(made.bytes).getUint32(80, true)).toBe(2);
    expect(lowestZ(made.bytes)).toBeCloseTo(0, 5);
  });

  it('refuses a print that floats above or sinks below the plate, and one with no supports', () => {
    expect(printStl(tri(2, 3, 2), tri(1, 2, 2), still)).toMatchObject({ error: expect.stringMatching(/not sit on the plate \(lowest point 1\.00 mm\)/) });
    expect(printStl(tri(2, 3, 2), tri(0, 2, 2), { position: [0, -1, 0], rotation: [0, 0, 0] })).toMatchObject({ error: expect.stringMatching(/-1\.00 mm/) });
    expect(printStl(tri(2, 3, 2), { positions: new Float32Array(), indices: new Uint32Array() }, still)).toMatchObject({ error: expect.stringMatching(/no supports/) });
  });
});
