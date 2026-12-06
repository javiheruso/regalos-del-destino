import type { CursorMap } from '../domain/comments';
import type { GameState } from '../engine/types';
import type { GameSnapshot } from './types';

export function createSnapshot(
  state: GameState,
  cursors: CursorMap,
  now: number = Date.now(),
): GameSnapshot {
  return { state, cursors, savedAt: now };
}

/** A welcome or finished game has nothing meaningful to resume. */
export function isRecoverableSnapshot(
  snapshot: GameSnapshot | null,
): snapshot is GameSnapshot {
  if (!snapshot) return false;
  return snapshot.state.phase !== 'welcome' && snapshot.state.phase !== 'finished';
}
