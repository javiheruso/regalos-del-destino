import { useEffect } from 'react';
import type { Dispatch } from 'react';
import { isTimerRunning } from '../engine/reducer';
import type { GameEvent, GameState } from '../engine/types';

const TICK_MS = 250;

/**
 * Feeds real elapsed time (not tick counts) to the engine. The interval only
 * refreshes the display; a throttled tab still reports the correct delta.
 */
export function useGameTimer(
  state: GameState,
  dispatch: Dispatch<GameEvent>,
  enabled: boolean,
): void {
  const running = isTimerRunning(state);
  const pendingEnd = state.pendingEnd;

  useEffect(() => {
    if (!enabled || !running || pendingEnd) return;
    let last = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const interval = window.setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const delta = Math.max(0, now - last);
      last = now;
      if (delta > 0) dispatch({ type: 'TICK', deltaMs: delta });
    }, TICK_MS);
    return () => window.clearInterval(interval);
  }, [enabled, running, pendingEnd, dispatch]);
}
