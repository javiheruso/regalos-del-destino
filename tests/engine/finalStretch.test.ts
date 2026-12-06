import { describe, expect, it } from 'vitest';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { createInitialState, gameReducer, turnEndsMatch } from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    phasesEnabled: false,
    players: 2,
    rounds: 1,
    ...patch,
  };
}

function start(patch: Partial<SessionConfig> = {}): GameState {
  let state = createInitialState();
  state = gameReducer(state, {
    type: 'START_GAME',
    config: config(patch),
    actions: createFactoryActions(),
  });
  return gameReducer(state, { type: 'INTRO_COMPLETE' });
}

function spinToExecuting(state: GameState, random = 0): GameState {
  let next = gameReducer(state, { type: 'SPIN_REQUESTED', random });
  next = gameReducer(next, {
    type: 'SPIN_ANIMATION_ENDED',
    turnToken: next.turnToken,
  });
  return gameReducer(next, {
    type: 'MAIN_NARRATION_ENDED',
    turnToken: next.turnToken,
  });
}

function dispatch(state: GameState, event: GameEvent): GameState {
  return gameReducer(state, event);
}

describe('final-stretch warning bookkeeping', () => {
  it('starts with no delivered warnings', () => {
    expect(createInitialState().finalStretchWarnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
  });

  it('records each warning once and ignores a duplicate delivery', () => {
    const state = createInitialState();
    const once = dispatch(state, {
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastRound',
    });
    expect(once.finalStretchWarnings.lastRound).toBe(true);
    expect(once.finalStretchWarnings.lastTurn).toBe(false);

    const twice = dispatch(once, {
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastRound',
    });
    expect(twice).toBe(once);
  });

  it('resets delivered warnings for a new game', () => {
    const played = dispatch(createInitialState(), {
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastMinute',
    });
    const next = dispatch(played, { type: 'NEW_GAME' });
    expect(next.finalStretchWarnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
  });

  it('normalizes a restored state that predates the final stretch', () => {
    const base = createInitialState();
    const legacy = { ...base } as Partial<GameState>;
    delete legacy.finalStretchWarnings;
    const restored = dispatch(base, {
      type: 'RESTORE',
      state: legacy as GameState,
    });
    expect(restored.finalStretchWarnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
  });
});

describe('turn ending detection', () => {
  it('detects the last turn and finishes without advancing the player', () => {
    let state = start({ players: 2, rounds: 1 });
    state = spinToExecuting(state);
    expect(state.phase).toBe('executing-action');
    expect(turnEndsMatch(state)).toBe(false);

    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.phase).toBe('awaiting-spin');
    expect(state.player).toBe(2);
    expect(state.confirmedTurns).toBe(1);

    state = spinToExecuting(state);
    expect(state.phase).toBe('executing-action');
    expect(turnEndsMatch(state)).toBe(true);

    const playerBeforeClose = state.player;
    // The terminal action only accepts the courtesy timer's automatic close.
    const ignored = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(ignored).toBe(state);
    state = dispatch(state, { type: 'ADVANCE_TURN', automatic: true });
    expect(state.phase).toBe('finished');
    expect(state.player).toBe(playerBeforeClose);
    expect(state.confirmedTurns).toBe(2);
  });

  it('treats a pending time end as the end of the match', () => {
    let state = start({ players: 2, rounds: 3 });
    state = spinToExecuting(state);
    expect(turnEndsMatch(state)).toBe(false);
    expect(turnEndsMatch({ ...state, pendingEnd: true })).toBe(true);
  });

  it('keeps a non-final normal action waiting until a manual advance', () => {
    let state = start({ players: 2, rounds: 2 });
    state = spinToExecuting(state);
    expect(state.phase).toBe('executing-action');
    expect(turnEndsMatch(state)).toBe(false);

    // A long tick must not confirm a normal turn on its own.
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('executing-action');
    expect(state.confirmedTurns).toBe(0);

    // The explicit control is the only confirmation path.
    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.phase).toBe('awaiting-spin');
    expect(state.confirmedTurns).toBe(1);
    expect(state.player).toBe(2);
  });

  it('finishes immediately when the clock expires while awaiting a spin', () => {
    let state = start({ completionMode: 'time', durationMinutes: 1 });
    expect(state.phase).toBe('awaiting-spin');
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('finished');
  });

  it('never classifies a repeat spin as a final action', () => {
    let state = start({ players: 2, rounds: 1 });
    state = spinToExecuting(state);
    const repeat = {
      ...state,
      phase: 'spin-again' as const,
      result: {
        actionId: 'vuelve-girar',
        actionName: 'Vuelve a girar',
        actionType: 'repeat' as const,
        actionEffect: 'none' as const,
        image: null,
        audio: null,
        specific: [],
        turnToken: state.turnToken,
      },
    };
    expect(turnEndsMatch(repeat)).toBe(false);
  });
});
