import { describe, expect, it } from 'vitest';
import { advanceCursor, resetCursors, specificCursorKey } from '../../src/domain/comments';

describe('comment cursors', () => {
  it('plays every item before wrapping', () => {
    let cursors = resetCursors();
    const indices: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const step = advanceCursor(cursors, 'spin', 3);
      cursors = step.cursors;
      indices.push(step.index);
    }
    expect(indices).toEqual([0, 1, 2, 0, 1, 2, 0]);
  });

  it('keeps independent cursors per list', () => {
    let cursors = resetCursors();
    const a = advanceCursor(cursors, 'wait', 2);
    cursors = a.cursors;
    const b = advanceCursor(cursors, specificCursorKey('cambia-regalo'), 2);
    cursors = b.cursors;
    const c = advanceCursor(cursors, 'wait', 2);
    expect([a.index, b.index, c.index]).toEqual([0, 0, 1]);
  });

  it('returns -1 for empty lists without moving the cursor', () => {
    const step = advanceCursor(resetCursors(), 'spin', 0);
    expect(step.index).toBe(-1);
    expect(step.cursors).toEqual({});
  });

  it('recovers from a corrupted negative cursor', () => {
    const step = advanceCursor({ spin: -1 }, 'spin', 3);
    expect(step.index).toBe(2);
    expect(step.cursors.spin).toBe(0);
  });
});
