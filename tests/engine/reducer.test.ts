import { describe, expect, it } from 'vitest';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import {
  createInitialState,
  gameReducer,
  selectControls,
} from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';

const config = (patch: Partial<SessionConfig> = {}): SessionConfig => ({
  ...DEFAULT_CONFIG,
  ...patch,
});

function start(patch: Partial<SessionConfig> = {}): GameState {
  let state = createInitialState();
  state = gameReducer(state, {
    type: 'START_GAME',
    config: config(patch),
    actions: createFactoryActions(),
  });
  state = gameReducer(state, { type: 'INTRO_COMPLETE' });
  return state;
}

function dispatch(state: GameState, event: GameEvent): GameState {
  return gameReducer(state, event);
}

function spinToExecuting(state: GameState, random = 0): GameState {
  let next = dispatch(state, { type: 'SPIN_REQUESTED', random });
  next = dispatch(next, {
    type: 'SPIN_ANIMATION_ENDED',
    turnToken: next.turnToken,
  });
  next = dispatch(next, {
    type: 'MAIN_NARRATION_ENDED',
    turnToken: next.turnToken,
  });
  return next;
}

/** Spins until the pre-chosen action is not a repeat, then confirms the turn. */
function confirmNormalTurn(state: GameState): GameState {
  let next = state;
  let random = 0;
  next = dispatch(next, { type: 'SPIN_REQUESTED', random });
  next = dispatch(next, {
    type: 'SPIN_ANIMATION_ENDED',
    turnToken: next.turnToken,
  });
  next = dispatch(next, {
    type: 'MAIN_NARRATION_ENDED',
    turnToken: next.turnToken,
  });
  while (next.phase === 'spin-again') {
    random = 0;
    next = dispatch(next, { type: 'SPIN_REQUESTED', random });
    next = dispatch(next, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: next.turnToken,
    });
    next = dispatch(next, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: next.turnToken,
    });
  }
  expect(next.phase).toBe('executing-action');
  return dispatch(next, { type: 'ADVANCE_TURN' });
}

describe('welcome and intro', () => {
  it('starts at welcome with no spin controls', () => {
    const state = createInitialState();
    expect(state.phase).toBe('welcome');
    expect(selectControls(state)).toMatchObject({
      canSpin: false,
      canAdvance: false,
    });
  });

  it('enters intro on START_GAME and enables spin only after intro completes', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions: createFactoryActions(),
    });
    expect(state.phase).toBe('intro');
    expect(selectControls(state).canSpin).toBe(false);
    state = dispatch(state, { type: 'INTRO_COMPLETE' });
    expect(state.phase).toBe('awaiting-spin');
    expect(selectControls(state)).toMatchObject({
      canSpin: true,
      canAdvance: false,
    });
  });

  it('rejects invalid configuration and keeps the game at welcome', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config({ players: 1 }),
      actions: createFactoryActions(),
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('jugadores');
  });

  it('rejects starting with zero active actions', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions: createFactoryActions().map((a) => ({ ...a, active: false })),
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('al menos una acción activa');
  });

  it('starts the intro only once for a double start dispatch', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions: createFactoryActions(),
    });
    const started = state;
    const double = dispatch(state, {
      type: 'START_GAME',
      config: config({ players: 4 }),
      actions: createFactoryActions(),
    });
    expect(double).toBe(started);
    expect(double.phase).toBe('intro');
    expect(double.config.players).toBe(DEFAULT_CONFIG.players);
  });
});

describe('spin lifecycle and idempotency', () => {
  it('pre-chooses the result before the animation and matches the narration', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    expect(state.phase).toBe('spinning');
    expect(state.result?.actionId).toBe('cambia-regalo');
    expect(state.result?.actionName).toBe('Cambia tu regalo');
    expect(state.result?.turnToken).toBe(state.turnToken);
    expect(selectControls(state)).toMatchObject({
      canSpin: false,
      canAdvance: false,
    });
  });

  it('ignores a second spin while spinning (double click)', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    const token = state.turnToken;
    const afterSecond = dispatch(state, { type: 'SPIN_REQUESTED', random: 0.9 });
    expect(afterSecond).toBe(state);
    expect(afterSecond.turnToken).toBe(token);
    expect(afterSecond.result?.actionId).toBe('cambia-regalo');
  });

  it('ignores stale animation and narration events', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    const staleToken = state.turnToken - 1;
    expect(
      dispatch(state, {
        type: 'SPIN_ANIMATION_ENDED',
        turnToken: staleToken,
      }).phase,
    ).toBe('spinning');
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('narrating-main');
    expect(
      dispatch(state, {
        type: 'MAIN_NARRATION_ENDED',
        turnToken: state.turnToken - 1,
      }).phase,
    ).toBe('narrating-main');
  });

  it('enables advance after the main narration for normal actions', () => {
    let state = start();
    state = spinToExecuting(state);
    expect(state.phase).toBe('executing-action');
    expect(selectControls(state)).toMatchObject({
      canSpin: false,
      canAdvance: true,
    });
  });

  it('advances exactly once on a double SIGUIENTE JUGADOR', () => {
    let state = start();
    state = spinToExecuting(state);
    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.confirmedTurns).toBe(1);
    expect(state.player).toBe(2);
    const afterSecond = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(afterSecond).toBe(state);
    expect(afterSecond.confirmedTurns).toBe(1);
  });
});

describe('rounds and repetition', () => {
  it('reaches 12 confirmed turns for 4 players x 3 rounds and never plays round 4', () => {
    let state = start({ players: 4, rounds: 3 });
    for (let turn = 0; turn < 12; turn += 1) {
      expect(state.phase).toBe('awaiting-spin');
      state = confirmNormalTurn(state);
    }
    expect(state.phase).toBe('finished');
    expect(state.confirmedTurns).toBe(12);
    expect(state.round).toBe(3);
    expect(state.player).toBe(4);
  });

  it('spin-again keeps the same player, round and confirmed turn count', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0.85 });
    expect(state.result?.actionType).toBe('repeat');
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('spin-again');
    expect(state.confirmedTurns).toBe(0);
    expect(state.player).toBe(1);
    expect(state.round).toBe(1);
    expect(selectControls(state)).toMatchObject({
      canSpin: true,
      canAdvance: false,
    });
    expect(state.result?.actionId).toBe('vuelve-girar');
  });

  it('a repeated spin followed by a normal action confirms one turn', () => {
    let state = start();
    state = confirmNormalTurn(state);
    expect(state.confirmedTurns).toBe(1);
  });

  it('lose-turn requires a manual confirmation', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0.95 });
    expect(state.result?.actionType).toBe('lose');
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('executing-action');
    expect(state.confirmedTurns).toBe(0);
    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.confirmedTurns).toBe(1);
  });

  it('finishes a first-limit game when rounds are exhausted', () => {
    let state = start({ players: 2, rounds: 1, completionMode: 'first' });
    state = confirmNormalTurn(state);
    expect(state.phase).toBe('awaiting-spin');
    state = confirmNormalTurn(state);
    expect(state.phase).toBe('finished');
    expect(state.confirmedTurns).toBe(2);
  });
});

describe('timer and completion modes', () => {
  it('finishes immediately when time runs out while awaiting a spin', () => {
    let state = start({ completionMode: 'time', durationMinutes: 1 });
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('finished');
  });

  it('defers the end while a normal turn is in progress', () => {
    let state = start({ completionMode: 'time', durationMinutes: 1 });
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.pendingEnd).toBe(true);
    expect(state.phase).toBe('narrating-main');
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('executing-action');
    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.phase).toBe('finished');
  });

  it('does not start another spin when time expires on a repeat result', () => {
    let state = start({ completionMode: 'time', durationMinutes: 1 });
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0.85 });
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('finished');
  });

  it('closes immediately when time runs out while waiting to spin again', () => {
    let state = start({ completionMode: 'time', durationMinutes: 1 });
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0.85 });
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('spin-again');
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('finished');
  });

  it('ignores time in rounds mode but still tracks elapsed', () => {
    let state = start({ completionMode: 'rounds', durationMinutes: 1 });
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('awaiting-spin');
    expect(state.elapsedActiveMs).toBe(60_000);
  });

  it('finishes a combined game by time without waiting for rounds', () => {
    let state = start({ completionMode: 'first', durationMinutes: 1 });
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('finished');
  });
});

describe('pause and volume', () => {
  it('freezes the clock while paused and restores controls on resume', () => {
    let state = start();
    state = dispatch(state, { type: 'PAUSE' });
    expect(state.paused).toBe(true);
    expect(selectControls(state).canSpin).toBe(false);
    const paused = dispatch(state, { type: 'TICK', deltaMs: 5000 });
    expect(paused.elapsedActiveMs).toBe(state.elapsedActiveMs);
    state = dispatch(state, { type: 'RESUME' });
    expect(state.paused).toBe(false);
    expect(selectControls(state).canSpin).toBe(true);
  });

  it('does not offer pause during the spin animation or main narration', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    expect(selectControls(state).canPause).toBe(false);
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('narrating-main');
    expect(selectControls(state).canPause).toBe(false);
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(selectControls(state).canPause).toBe(true);
  });

  it('clamps volume updates', () => {
    let state = start();
    state = dispatch(state, { type: 'SET_VOICE_VOLUME', volume: 5 });
    expect(state.config.voiceVolume).toBe(1);
    state = dispatch(state, { type: 'SET_MUSIC_VOLUME', volume: 5 });
    expect(state.config.musicVolume).toBe(1);
    state = dispatch(state, { type: 'SET_SFX_VOLUME', volume: -2 });
    expect(state.config.sfxVolume).toBe(0);
  });

  it('tracks a blocked voice channel and clears it on reactivation', () => {
    let state = start();
    state = dispatch(state, {
      type: 'AUDIO_BLOCKED',
      message: 'bloqueado',
    });
    expect(state.audioBlocked).toBe(true);
    expect(state.error).toBe('bloqueado');
    state = dispatch(state, { type: 'AUDIO_REACTIVATED' });
    expect(state.audioBlocked).toBe(false);
    expect(state.error).toBeNull();
  });
});

describe('recovery', () => {
  it('restores a spinning snapshot as a paused result, without a new spin', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    const snapshot = state;
    let restored = createInitialState();
    restored = dispatch(restored, { type: 'RESTORE', state: snapshot });
    expect(restored.phase).toBe('narrating-main');
    expect(restored.paused).toBe(true);
    expect(restored.result?.actionId).toBe('cambia-regalo');
    expect(selectControls(restored)).toMatchObject({
      canSpin: false,
      canAdvance: false,
    });
    restored = dispatch(restored, { type: 'RESUME' });
    restored = dispatch(restored, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: restored.turnToken,
    });
    expect(restored.phase).toBe('executing-action');
  });

  it('does not re-roll when restoring a snapshot mid-narration', () => {
    let state = start();
    state = dispatch(state, { type: 'SPIN_REQUESTED', random: 0 });
    state = dispatch(state, {
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    const resultId = state.result?.actionId;
    const restored = dispatch(createInitialState(), { type: 'RESTORE', state });
    expect(restored.result?.actionId).toBe(resultId);
    expect(restored.turnToken).toBe(state.turnToken);
  });

  it('starts a new game back at welcome with reset counters', () => {
    let state = start();
    state = confirmNormalTurn(state);
    state = dispatch(state, { type: 'NEW_GAME' });
    expect(state.phase).toBe('welcome');
    expect(state.confirmedTurns).toBe(0);
    expect(state.player).toBe(1);
    expect(state.round).toBe(1);
    expect(state.result).toBeNull();
  });
});
