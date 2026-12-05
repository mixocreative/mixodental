import { describe, expect, it } from 'vitest';
import { toolLine } from './EditBar';

describe('the tool line under the Support Edit Mode switch', () => {
  it('says Drag over in Unselect takes supports out of the selection (UX sweep B7)', () => {
    expect(toolLine('drag', 'aligner', true)).toBe('drag over supports to unselect them.');
    expect(toolLine('drag', 'aligner')).toBe('drag over supports to select them, then press Delete.');
  });
});
