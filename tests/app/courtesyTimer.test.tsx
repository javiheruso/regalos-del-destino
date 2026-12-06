import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createFactoryActions } from '../../src/domain/actions';
import {
  DEFAULT_CONFIG,
  type CompletionMode,
  type SessionConfig,
} from '../../src/domain/session';
import { createInitialState } from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';
import { useCourtesyTimer } from '../../src/app/useCourtesyTimer';

afterEach(() => {
  vi.useRealTimers();
});

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    players: 2,
    rounds: 2,
    phasesEnabled: false,
    ...patch,
  };
}

function executingState(
  actionId: string,
  patch: Partial<GameState> = {},
  configPatch: Partial<SessionConfig> = {},
): GameState {
  const base = createInitialState(config(configPatch), createFactoryActions());
  return {
    ...base,
    phase: 'executing-action',
    player: 1,
    confirmedTurns: 0,
    result: {
      actionId,
      actionName: actionId,
      actionType: 'normal',
      actionEffect: 'none',
      image: null,
      audio: null,
      specific: [],
      turnToken: base.turnToken,
    },
    ...patch,
  };
}

/**
 * A state whose executing action is the last of the match for each completion
 * mode: the last slot in rounds/first, and an expired clock in time mode.
 */
function finalState(
  actionId: string,
  mode: CompletionMode,
  patch: Partial<GameState> = {},
): GameState {
  const configPatch: Partial<SessionConfig> = {
    rounds: 1,
    completionMode: mode,
  };
  const base = executingState(
    actionId,
    {
      player: 2,
      confirmedTurns: 1,
      ...patch,
    },
    configPatch,
  );
  if (mode !== 'time') return base;
  return { ...base, pendingEnd: true };
}

describe('useCourtesyTimer', () => {
  it('keeps a normal action visible for 60 seconds without closing it', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    renderHook(() => useCourtesyTimer(executingState('cambia-regalo'), dispatch, true));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not close a normal turn without the manual advance', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const state = executingState('duelo');
    const { rerender } = renderHook(
      ({ current }: { current: GameState }) => useCourtesyTimer(current, dispatch, true),
      { initialProps: { current: state } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();

    // The manual control moves the engine to `awaiting-spin`; the hook must
    // never fire a second, automatic advance afterwards.
    rerender({ current: { ...state, phase: 'awaiting-spin' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each<CompletionMode>(['rounds', 'first', 'time'])(
    'auto-closes the final action after its exact courtesy margin (%s mode)',
    async (mode) => {
      vi.useFakeTimers();
      const dispatch = vi.fn<(event: GameEvent) => void>();
      renderHook(() => useCourtesyTimer(finalState('duelo', mode), dispatch, true));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(24_999);
      });
      expect(dispatch).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(dispatch).toHaveBeenCalledWith({
        type: 'ADVANCE_TURN',
        automatic: true,
      });
    },
  );

  it('closes immediately when the clock expires after the courtesy margin', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const state = executingState(
      'cambia-regalo',
      { elapsedActiveMs: 45_000 },
      { completionMode: 'time', durationMinutes: 1 },
    );
    const { rerender } = renderHook(
      ({ current }: { current: GameState }) => useCourtesyTimer(current, dispatch, true),
      { initialProps: { current: state } },
    );

    // 11 s pass: the 10 s courtesy margin has already elapsed and the match
    // clock runs out afterwards.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(dispatch).not.toHaveBeenCalled();

    rerender({
      current: {
        ...state,
        elapsedActiveMs: 60_000,
        pendingEnd: true,
      },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(dispatch).toHaveBeenCalledWith({
        type: 'ADVANCE_TURN',
        automatic: true,
      });
  });

  it('never auto-closes a repeat spin', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const state = {
      ...executingState('vuelve-girar'),
      phase: 'spin-again' as const,
      result: {
        ...executingState('vuelve-girar').result!,
        actionType: 'repeat' as const,
      },
    };
    renderHook(() => useCourtesyTimer(state, dispatch, true));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not run while paused and restarts a full margin on resume', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const state = finalState('duelo', 'rounds');
    const { rerender } = renderHook(
      ({ current }: { current: GameState }) => useCourtesyTimer(current, dispatch, true),
      { initialProps: { current: { ...state, paused: true } } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(dispatch).not.toHaveBeenCalled();

    rerender({ current: state });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(24_999);
    });
    expect(dispatch).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(dispatch).toHaveBeenCalledWith({
        type: 'ADVANCE_TURN',
        automatic: true,
      });
  });

  it('clears the timer when the turn is confirmed early', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const state = finalState('duelo', 'rounds');
    const { rerender } = renderHook(
      ({ current }: { current: GameState }) => useCourtesyTimer(current, dispatch, true),
      { initialProps: { current: state } },
    );

    rerender({ current: { ...state, phase: 'awaiting-spin' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not schedule while persistence is disabled', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    renderHook(() =>
      useCourtesyTimer(finalState('pierdes-turno', 'rounds'), dispatch, false),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });
});
