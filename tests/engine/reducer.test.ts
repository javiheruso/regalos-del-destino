import { describe, expect, it } from 'vitest';
import { createFactoryActions, type ActionDefinition } from '../../src/domain/actions';
import {
  DEFAULT_CONFIG,
  type SessionConfig,
} from '../../src/domain/session';
import {
  createInitialState,
  gameReducer,
  isTimerRunning,
  selectControls,
} from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';

const ORIGINAL_IDS = new Set([
  'cambia-regalo',
  'todos-derecha',
  'todos-izquierda',
  'abre-regalo',
  'roba-abierto',
  'roba-cerrado',
  'bloquea-regalo',
  'intercambia-otros',
  'vuelve-girar',
  'pierdes-turno',
]);

/** The original ten actions, used for deterministic uniform-draw tests. */
function legacyActions(): ActionDefinition[] {
  return createFactoryActions().filter((action) => ORIGINAL_IDS.has(action.id));
}

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return { ...DEFAULT_CONFIG, phasesEnabled: false, ...patch };
}

function start(
  patch: Partial<SessionConfig> = {},
  actions: ActionDefinition[] = legacyActions(),
): GameState {
  let state = createInitialState();
  state = gameReducer(state, {
    type: 'START_GAME',
    config: config(patch),
    actions,
  });
  state = gameReducer(state, { type: 'INTRO_COMPLETE' });
  return state;
}

/** Starts a V2 match with all 20 actions and phases toggled by `patch`. */
function startV2(patch: Partial<SessionConfig> = {}): GameState {
  let state = createInitialState();
  state = gameReducer(state, {
    type: 'START_GAME',
    config: { ...DEFAULT_CONFIG, players: 4, rounds: 3, ...patch },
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
  next = spinToExecuting(next, 0);
  while (next.phase === 'spin-again') {
    next = spinToExecuting(next, 0);
  }
  expect(next.phase).toBe('executing-action');
  // A closing turn is confirmed by the courtesy timer, which is the only path
  // allowed to resolve the terminal action of the match.
  return dispatch(next, { type: 'ADVANCE_TURN', automatic: true });
}

/**
 * Injects a chosen action as the current executable result and advances. This
 * isolates deterministic turn-order/freeze tests from the draw.
 */
function resolveAction(
  state: GameState,
  actionId: string,
  options: { breakFreeze?: boolean } = {},
): GameState {
  const action = state.actions.find((candidate) => candidate.id === actionId);
  if (!action) throw new Error(`Missing action ${actionId}`);
  const withResult: GameState = {
    ...state,
    phase: 'executing-action',
    result: {
      actionId: action.id,
      actionName: action.name,
      actionType: action.type,
      actionEffect: action.effect,
      image: null,
      audio: null,
      specific: [],
      turnToken: state.turnToken,
    },
  };
  return gameReducer(withResult, {
    type: 'ADVANCE_TURN',
    breakFreeze: options.breakFreeze,
    automatic: true,
  });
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
      actions: legacyActions(),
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
      actions: legacyActions(),
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('jugadores');
  });

  it('rejects starting with zero active actions', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions: legacyActions().map((a) => ({ ...a, active: false })),
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('al menos una acción activa');
  });

  it('rejects starting when an action weight is outside 0..100', () => {
    let state = createInitialState();
    const actions = createFactoryActions().map((action) =>
      action.id === 'duelo'
        ? { ...action, weights: { discovery: -1, conquest: 101 } }
        : action,
    );
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions,
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('pesos');
  });

  it('rejects starting when a phase has no weight', () => {
    let state = createInitialState();
    const actions = createFactoryActions().map((action) => ({
      ...action,
      weights: { discovery: 0, conquest: 1 },
    }));
    state = dispatch(state, {
      type: 'START_GAME',
      config: { ...DEFAULT_CONFIG, phasesEnabled: true },
      actions,
    });
    expect(state.phase).toBe('welcome');
    expect(state.error).toContain('descubrimiento');
  });

  it('starts the intro only once for a double start dispatch', () => {
    let state = createInitialState();
    state = dispatch(state, {
      type: 'START_GAME',
      config: config(),
      actions: legacyActions(),
    });
    const started = state;
    const double = dispatch(state, {
      type: 'START_GAME',
      config: config({ players: 4 }),
      actions: legacyActions(),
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
      terminal: false,
    });
  });

  it('disables manual advance for the terminal action of the match', () => {
    let state = start({ players: 2, rounds: 1 });
    state = confirmNormalTurn(state);
    expect(state.phase).toBe('awaiting-spin');
    state = spinToExecuting(state, 0);
    while (state.phase === 'spin-again') {
      state = spinToExecuting(state, 0);
    }
    expect(state.phase).toBe('executing-action');
    expect(selectControls(state)).toMatchObject({
      canSpin: false,
      canAdvance: false,
      canBreakFreeze: false,
      terminal: true,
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
    state = dispatch(state, { type: 'ADVANCE_TURN', automatic: true });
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

describe('direction and skip turn order', () => {
  it('changes only the direction and selects the previous seat', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'cambio-sentido');
    expect(state.direction).toBe(-1);
    expect(state.confirmedTurns).toBe(1);
    expect(state.round).toBe(1);
    expect(state.player).toBe(4);
  });

  it('toggles direction twice and never alters progress counters', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'cambio-sentido');
    expect(state.player).toBe(4);
    state = resolveAction(state, 'cambio-sentido');
    expect(state.direction).toBe(1);
    expect(state.confirmedTurns).toBe(2);
    expect(state.player).toBe(1);
  });

  it('follows P9 with P8 when reversing in a 15-player match', () => {
    let state = startV2({ players: 15, rounds: 2, phasesEnabled: false });
    // Advance positionally to P9 by playing P1..P8 once.
    for (let turn = 0; turn < 8; turn += 1) {
      state = resolveAction(state, 'cambia-regalo');
    }
    expect(state.player).toBe(9);
    expect(state.confirmedTurns).toBe(8);

    state = resolveAction(state, 'cambio-sentido');
    expect(state.direction).toBe(-1);
    // P8 already played, but there is no quota filter: it is next again.
    expect(state.player).toBe(8);
    expect(state.confirmedTurns).toBe(9);
    expect(state.round).toBe(1);
  });

  it('skips the next positional seat and counts the skipped slot', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'salta-siguiente');
    // P1's played slot plus P2's skipped slot: two effective slots.
    expect(state.confirmedTurns).toBe(2);
    expect(state.player).toBe(3);
    expect(state.round).toBe(1);
  });

  it('skips in the reverse direction without consulting previous turns', () => {
    let state = startV2({ players: 15, rounds: 2, phasesEnabled: false });
    state = { ...state, player: 9, direction: -1, confirmedTurns: 8 };
    state = resolveAction(state, 'salta-siguiente');
    // P9 plays, P8 is skipped, and the next seat is P7.
    expect(state.confirmedTurns).toBe(10);
    expect(state.player).toBe(7);
  });

  it('with two players lets the current player act again after a skip', () => {
    let state = startV2({ players: 2, rounds: 2, phasesEnabled: false });
    state = resolveAction(state, 'salta-siguiente');
    expect(state.confirmedTurns).toBe(2);
    expect(state.round).toBe(2);
    expect(state.player).toBe(1);
  });

  it('finishes when a skip consumes the final slot', () => {
    let state = startV2({ players: 2, rounds: 1, phasesEnabled: false });
    state = resolveAction(state, 'salta-siguiente');
    expect(state.phase).toBe('finished');
    expect(state.confirmedTurns).toBe(2);
    expect(state.round).toBe(1);
  });

  it('counts skip slots toward round progress and completion', () => {
    // 3 players x 2 rounds = 6 slots. Each skip consumes two slots.
    let state = startV2({ players: 3, rounds: 2, phasesEnabled: false });
    state = resolveAction(state, 'salta-siguiente'); // P1 + P2 -> 2/3 round 1
    expect(state.round).toBe(1);
    state = resolveAction(state, 'salta-siguiente'); // P3 + P1 -> round 2
    expect(state.round).toBe(2);
    expect(state.confirmedTurns).toBe(4);
    state = resolveAction(state, 'salta-siguiente'); // P2 + P3 -> finished
    expect(state.phase).toBe('finished');
    expect(state.confirmedTurns).toBe(6);
  });
});

describe('global freeze counter', () => {
  it('starts a freeze that does not decrement on its own activating turn', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    expect(state.activeFreeze).toEqual({ remaining: 3 });
    expect(state.confirmedTurns).toBe(1);
  });

  it('decrements on completed effective turns by any player', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    state = resolveAction(state, 'cambia-regalo'); // P2
    expect(state.activeFreeze).toEqual({ remaining: 2 });
    state = resolveAction(state, 'cambia-regalo'); // P3
    expect(state.activeFreeze).toEqual({ remaining: 1 });
  });

  it('never decrements on a repeat spin', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    expect(state.activeFreeze).toEqual({ remaining: 3 });
    // A repeat spin ends the main narration but is not an effective turn.
    state = {
      ...state,
      phase: 'narrating-main',
      result: {
        actionId: 'vuelve-girar',
        actionName: 'Vuelve a girar',
        actionType: 'repeat',
        actionEffect: 'none',
        image: null,
        audio: null,
        specific: [],
        turnToken: state.turnToken,
      },
    };
    state = dispatch(state, {
      type: 'MAIN_NARRATION_ENDED',
      turnToken: state.turnToken,
    });
    expect(state.phase).toBe('spin-again');
    expect(state.activeFreeze).toEqual({ remaining: 3 });
  });

  it('decrements once for the played turn but not for the skipped slot', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    state = resolveAction(state, 'salta-siguiente');
    // The played turn decrements 3 -> 2; the skipped slot counts progress but
    // is not a played effective turn, so the counter does not tick again.
    expect(state.activeFreeze).toEqual({ remaining: 2 });
    expect(state.confirmedTurns).toBe(3);
  });

  it('decrements on pierdes-turno because it is a played effective turn', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    state = resolveAction(state, 'pierdes-turno');
    expect(state.activeFreeze).toEqual({ remaining: 2 });
  });

  it('reaches zero only when the final turn completes', () => {
    let state = startV2({ phasesEnabled: false });
    state = { ...state, activeFreeze: { remaining: 1 } };
    state = resolveAction(state, 'cambia-regalo');
    expect(state.activeFreeze).toBeNull();
  });

  it('replaces an existing freeze and resets the counter', () => {
    let state = startV2({ phasesEnabled: false, freezeTurns: 5 });
    state = resolveAction(state, 'congelado');
    state = resolveAction(state, 'cambia-regalo'); // decrement to 4
    expect(state.activeFreeze).toEqual({ remaining: 4 });
    state = resolveAction(state, 'congelado'); // activating turn: old 4 -> 3, new 5
    expect(state.activeFreeze).toEqual({ remaining: 5 });
  });
});

describe('rompe-escudo human decision', () => {
  it('clears the counter only on explicit confirmation', () => {
    let state = startV2({ phasesEnabled: false });
    state = { ...state, activeFreeze: { remaining: 3 } };
    const kept = resolveAction(state, 'rompe-escudo', { breakFreeze: false });
    expect(kept.activeFreeze).toEqual({ remaining: 2 });

    const cleared = resolveAction(state, 'rompe-escudo', { breakFreeze: true });
    expect(cleared.activeFreeze).toBeNull();
  });

  it('offers the decision only with an active freeze', () => {
    const withoutFreeze = startV2({ phasesEnabled: false });
    const action = withoutFreeze.actions.find((a) => a.id === 'rompe-escudo');
    if (!action) throw new Error('missing rompe-escudo');
    const executing: GameState = {
      ...withoutFreeze,
      phase: 'executing-action',
      result: {
        actionId: action.id,
        actionName: action.name,
        actionType: action.type,
        actionEffect: action.effect,
        image: null,
        audio: null,
        specific: [],
        turnToken: withoutFreeze.turnToken,
      },
    };
    expect(selectControls(executing).canBreakFreeze).toBe(false);
    const withFreeze: GameState = { ...executing, activeFreeze: { remaining: 2 } };
    expect(selectControls(withFreeze).canBreakFreeze).toBe(true);
  });
});

describe('phase transition and opening', () => {
  it('defers the transition until the current turn resolves', () => {
    let state = startV2({ players: 4, rounds: 3, phasesEnabled: true });
    for (let turn = 0; turn < 4; turn += 1) {
      state = resolveAction(state, 'cambia-regalo');
      expect(state.phase).toBe('awaiting-spin');
    }
    expect(state.confirmedTurns).toBe(4);
    state = resolveAction(state, 'cambia-regalo');
    expect(state.confirmedTurns).toBe(5);
    expect(state.phase).toBe('collective-opening');
    expect(state.segment).toBe('discovery');
    expect(state.pendingSegment).toBe('conquest');
    expect(state.openingDone).toBe(false);
  });

  it('pauses the timer during the opening and resumes into conquest', () => {
    let state = startV2({
      players: 4,
      rounds: 3,
      phasesEnabled: true,
    });
    for (let turn = 0; turn < 4; turn += 1) {
      state = resolveAction(state, 'cambia-regalo');
    }
    state = resolveAction(state, 'cambia-regalo');
    expect(state.phase).toBe('collective-opening');
    const before = state.elapsedActiveMs;
    expect(isTimerRunning(state)).toBe(false);
    state = dispatch(state, { type: 'TICK', deltaMs: 5000 });
    expect(state.elapsedActiveMs).toBe(before);
    state = dispatch(state, { type: 'COLLECTIVE_OPENING_ENDED' });
    expect(state.phase).toBe('awaiting-spin');
    expect(state.segment).toBe('conquest');
    expect(state.openingDone).toBe(true);
    expect(state.pendingSegment).toBeNull();
  });

  it('opens immediately when the time boundary is crossed while idle', () => {
    let state = startV2({
      players: 4,
      rounds: 3,
      phasesEnabled: true,
      completionMode: 'time',
      durationMinutes: 10,
    });
    state = dispatch(state, { type: 'TICK', deltaMs: 240_000 });
    expect(state.phase).toBe('collective-opening');
    expect(state.pendingSegment).toBe('conquest');
  });

  it('never expires while the opening is displayed', () => {
    let state = startV2({
      players: 4,
      rounds: 3,
      phasesEnabled: true,
      completionMode: 'time',
      durationMinutes: 10,
    });
    state = {
      ...state,
      phase: 'collective-opening',
      pendingSegment: 'conquest',
      openingDone: false,
      elapsedActiveMs: 599_999,
    };
    state = dispatch(state, { type: 'TICK', deltaMs: 60_000 });
    expect(state.phase).toBe('collective-opening');
    expect(state.elapsedActiveMs).toBe(599_999);
  });

  it('does not open when the game ends on the same turn', () => {
    let state = startV2({
      players: 2,
      rounds: 1,
      phasesEnabled: true,
      completionMode: 'first',
      durationMinutes: 10,
    });
    state = resolveAction(state, 'cambia-regalo');
    expect(state.phase).toBe('collective-opening');
    state = dispatch(state, { type: 'COLLECTIVE_OPENING_ENDED' });
    state = { ...state, pendingEnd: true };
    state = resolveAction(state, 'cambia-regalo');
    expect(state.phase).toBe('finished');
    expect(state.pendingSegment).toBeNull();
  });

  it('does not offer pause during the collective opening', () => {
    const state: GameState = {
      ...startV2({ phasesEnabled: true }),
      phase: 'collective-opening',
      pendingSegment: 'conquest',
    };
    expect(selectControls(state).canPause).toBe(false);
    expect(selectControls(state).canEndOpening).toBe(true);
  });

  it('crosses the time threshold during an action and opens after the turn resolves', () => {
    let state = startV2({
      players: 4,
      rounds: 3,
      phasesEnabled: true,
      completionMode: 'time',
      durationMinutes: 10,
    });
    state = spinToExecuting(state, 0);
    while (state.phase === 'spin-again') {
      state = spinToExecuting(state, 0);
    }
    expect(state.phase).toBe('executing-action');
    // 40% of ten minutes = 240s; not enough to finish the game.
    state = dispatch(state, { type: 'TICK', deltaMs: 240_000 });
    expect(state.elapsedActiveMs).toBe(240_000);
    expect(state.pendingSegment).toBe('conquest');
    expect(state.phase).toBe('executing-action');
    state = dispatch(state, { type: 'ADVANCE_TURN' });
    expect(state.phase).toBe('collective-opening');
    expect(state.pendingSegment).toBe('conquest');
  });

  it('crosses the first-mode turn threshold while an action is resolved', () => {
    let state = startV2({
      players: 2,
      rounds: 1,
      phasesEnabled: true,
      completionMode: 'first',
      durationMinutes: 10,
    });
    // One resolved slot out of two is already past 40% in `first` mode.
    state = resolveAction(state, 'cambia-regalo');
    expect(state.confirmedTurns).toBe(1);
    expect(state.phase).toBe('collective-opening');
    expect(state.pendingSegment).toBe('conquest');
  });

  it('opens through rounds mode only after the boundary turn resolves', () => {
    let state = startV2({ players: 4, rounds: 3, phasesEnabled: true });
    for (let turn = 0; turn < 4; turn += 1) {
      state = resolveAction(state, 'cambia-regalo');
      expect(state.phase).toBe('awaiting-spin');
    }
    state = resolveAction(state, 'cambia-regalo');
    expect(state.phase).toBe('collective-opening');
    expect(state.confirmedTurns).toBe(5);
  });

  it('never opens with phases off in rounds mode (migrated V1 default)', () => {
    let state = startV2({ players: 4, rounds: 3, phasesEnabled: false });
    expect(state.openingDone).toBe(true);
    for (let turn = 0; turn < 5; turn += 1) {
      state = resolveAction(state, 'cambia-regalo');
      expect(state.phase).toBe('awaiting-spin');
    }
    expect(state.confirmedTurns).toBe(5);
    expect(state.pendingSegment).toBeNull();
    expect(state.segment).toBe('discovery');
  });

  it('never opens with phases off in time mode', () => {
    const state = dispatch(
      startV2({
        players: 4,
        rounds: 3,
        phasesEnabled: false,
        completionMode: 'time',
        durationMinutes: 10,
      }),
      { type: 'TICK', deltaMs: 240_000 },
    );
    expect(state.phase).toBe('awaiting-spin');
    expect(state.pendingSegment).toBeNull();
    expect(state.openingDone).toBe(true);
  });

  it('never opens with phases off in first mode', () => {
    const state = resolveAction(
      startV2({
        players: 2,
        rounds: 1,
        phasesEnabled: false,
        completionMode: 'first',
        durationMinutes: 10,
      }),
      'cambia-regalo',
    );
    expect(state.phase).toBe('awaiting-spin');
    expect(state.pendingSegment).toBeNull();
    expect(state.openingDone).toBe(true);
    expect(state.segment).toBe('discovery');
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

  it('restores the collective opening paused and waits for confirmation', () => {
    const opening: GameState = {
      ...startV2({ phasesEnabled: true }),
      phase: 'collective-opening',
      pendingSegment: 'conquest',
      openingDone: false,
      segment: 'discovery',
    };
    const restored = dispatch(createInitialState(), {
      type: 'RESTORE',
      state: opening,
    });
    expect(restored.phase).toBe('collective-opening');
    expect(restored.paused).toBe(true);
    expect(restored.segment).toBe('discovery');
    expect(restored.pendingSegment).toBe('conquest');
    expect(restored.openingDone).toBe(false);
    expect(restored.openingRestored).toBe(true);
    expect(isTimerRunning(restored)).toBe(false);

    // The explicit confirmation is the resume gesture: no confusing second
    // "Reanudar" step, and the timer runs again in conquest.
    const resumed = dispatch(restored, { type: 'COLLECTIVE_OPENING_ENDED' });
    expect(resumed.phase).toBe('awaiting-spin');
    expect(resumed.paused).toBe(false);
    expect(resumed.segment).toBe('conquest');
    expect(resumed.openingDone).toBe(true);
    expect(resumed.openingRestored).toBe(false);
    expect(isTimerRunning(resumed)).toBe(true);
  });

  it('does not decrement a restored freeze until a turn completes', () => {
    const withFreeze: GameState = {
      ...startV2({ phasesEnabled: false }),
      phase: 'awaiting-spin',
      activeFreeze: { remaining: 2 },
    };
    const restored = dispatch(createInitialState(), {
      type: 'RESTORE',
      state: withFreeze,
    });
    expect(restored.activeFreeze).toEqual({ remaining: 2 });
  });

  it('starts a new game back at welcome with reset counters', () => {
    let state = startV2({ phasesEnabled: false });
    state = resolveAction(state, 'congelado');
    state = resolveAction(state, 'cambio-sentido');
    const configBefore = state.config;
    state = dispatch(state, { type: 'NEW_GAME' });
    expect(state.phase).toBe('welcome');
    expect(state.confirmedTurns).toBe(0);
    expect(state.player).toBe(1);
    expect(state.round).toBe(1);
    expect(state.result).toBeNull();
    expect(state.activeFreeze).toBeNull();
    expect(state.direction).toBe(1);
    expect(state.segment).toBe('discovery');
    expect(state.pendingSegment).toBeNull();
    expect(state.config).toBe(configBefore);
  });
});
