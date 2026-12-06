/**
 * Sequential comment lists with independent cursors.
 *
 * Lists are never random. Every element is played before the list wraps, and
 * each list advances independently. Cursors survive round changes but reset on
 * a new game.
 */

export type CursorMap = Record<string, number>;

export const SPIN_CURSOR_KEY = 'spin';
export const WAIT_CURSOR_KEY = 'wait';
/** Independent sequential cursor for the final-stretch humor pool. */
export const FINAL_STRETCH_CURSOR_KEY = 'finalStretch';
/**
 * Which periodic pool plays next once the final stretch is active: even values
 * prefer the generic wait pool, odd values prefer the final-stretch pool. The
 * alternation is persisted with the other cursors so a recovery keeps it.
 */
export const WAIT_ALTERNATION_CURSOR_KEY = 'waitAlternation';

export function specificCursorKey(actionId: string): string {
  return `specific:${actionId}`;
}

export interface CursorStep {
  /** Index that should be played now, or -1 when the list is empty. */
  index: number;
  /** Cursor state after this step starts. */
  cursors: CursorMap;
}

/**
 * Reads the current index and advances the cursor for the next call.
 * An exhausted list wraps back to the first item only after every item played.
 */
export function advanceCursor(
  cursors: CursorMap,
  key: string,
  length: number,
): CursorStep {
  if (!Number.isInteger(length) || length <= 0) {
    return { index: -1, cursors };
  }
  const raw = cursors[key] ?? 0;
  const index = ((raw % length) + length) % length;
  return {
    index,
    cursors: { ...cursors, [key]: (index + 1) % length },
  };
}

/**
 * Reads the next index without moving the cursor. Callers advance only after the
 * browser confirms that playback started, so a blocked or failed play does not
 * skip a comment.
 */
export function peekCursor(
  cursors: CursorMap,
  key: string,
  refs: readonly string[],
): { index: number; ref: string | null } {
  if (refs.length === 0) return { index: -1, ref: null };
  const raw = cursors[key] ?? 0;
  const index = ((raw % refs.length) + refs.length) % refs.length;
  return { index, ref: refs[index] ?? null };
}

/**
 * Advances a cursor after the indexed item started playing. It is a pure no-op
 * for empty lists or negative indices.
 */
export function commitCursor(
  cursors: CursorMap,
  key: string,
  index: number,
  length: number,
): CursorMap {
  if (index < 0 || !Number.isInteger(length) || length <= 0) return cursors;
  return { ...cursors, [key]: (index + 1) % length };
}

export function resetCursors(): CursorMap {
  return {};
}
