import { useEffect, useRef } from 'react';
import type { Dispatch } from 'react';
import { courtesyMs } from '../domain/finalStretch';
import { turnEndsMatch } from '../engine/reducer';
import type { GameEvent, GameState } from '../engine/types';

/**
 * Closes the final action of the match after its courtesy margin.
 *
 * Non-terminal normal and lost actions stay visible indefinitely and only
 * advance through the explicit "Siguiente jugador" control. The terminal action
 * ignores manual advances and closes exclusively through this timer. The
 * courtesy margin is counted from the end of the main narration (entering
 * `executing-action`), so it can never cut the main narration. Repeat actions
 * live in `spin-again` and are never auto-closed. Pausing clears the timer;
 * resuming starts a fresh margin.
 */
export function useCourtesyTimer(
  state: GameState,
  dispatch: Dispatch<GameEvent>,
  enabled: boolean,
): void {
  const actionId = state.result?.actionId ?? null;
  const turnToken = state.turnToken;
  const executing =
    enabled &&
    !state.paused &&
    state.phase === 'executing-action' &&
    state.result !== null;
  const shouldClose = executing && turnEndsMatch(state);
  const deadline = useRef(0);
  const stateRef = useRef(state);

  // Keep the latest state available to the timer callback without reading a
  // ref during render. Declared before the scheduling effects so it is fresh
  // whenever a new timeout is armed.
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Freeze the courtesy deadline when the action starts (or after a resume,
  // which the spec treats as a fresh margin). A pause clears it.
  useEffect(() => {
    if (!executing || actionId === null) {
      deadline.current = 0;
      return;
    }
    deadline.current = Date.now() + courtesyMs(actionId);
  }, [executing, actionId, turnToken]);

  useEffect(() => {
    if (!shouldClose) return;
    const delay = Math.max(0, deadline.current - Date.now());
    const timer = window.setTimeout(() => {
      if (turnEndsMatch(stateRef.current)) {
        dispatch({ type: 'ADVANCE_TURN', automatic: true });
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [shouldClose, turnToken, dispatch]);
}
