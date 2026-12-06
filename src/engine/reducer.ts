import {
  activeActions,
  createFactoryActions,
  pickAction,
  sortActions,
} from '../domain/actions';
import {
  advancePosition,
  clampVolume,
  DEFAULT_CONFIG,
  isTimeUp,
  roundsExhausted,
  timeExpiryEffect,
  validateConfig,
  type SessionConfig,
  type TimedPhase,
} from '../domain/session';
import { validateActionsForStart } from '../domain/actionEditing';
import type { Controls, GameEvent, GameState, GameResult } from './types';

export function createInitialState(
  config: SessionConfig = DEFAULT_CONFIG,
  actions = createFactoryActions(),
): GameState {
  return {
    phase: 'welcome',
    config,
    actions: sortActions(actions),
    round: 1,
    player: 1,
    confirmedTurns: 0,
    elapsedActiveMs: 0,
    result: null,
    pendingEnd: false,
    paused: false,
    audioBlocked: false,
    turnToken: 0,
    error: null,
  };
}

function finish(state: GameState): GameState {
  return { ...state, phase: 'finished', paused: false, pendingEnd: false };
}

const TIMED_PHASES: readonly TimedPhase[] = [
  'awaiting-spin',
  'spinning',
  'narrating-main',
  'executing-action',
  'spin-again',
];

function isTimedPhase(phase: GameState['phase']): phase is TimedPhase {
  return (TIMED_PHASES as readonly string[]).includes(phase);
}

/** The clock runs only during active game phases; intro and pause are excluded. */
export function isTimerRunning(state: GameState): boolean {
  return !state.paused && isTimedPhase(state.phase);
}

export function selectControls(state: GameState): Controls {
  // Pause is offered only between audio/animation steps, never mid-spin or
  // mid-narration, so pausing cannot freeze media halfway.
  const canPause =
    state.phase === 'awaiting-spin' ||
    state.phase === 'executing-action' ||
    state.phase === 'spin-again';
  if (state.paused) {
    return { canSpin: false, canAdvance: false, canPause };
  }
  switch (state.phase) {
    case 'awaiting-spin':
    case 'spin-again':
      return { canSpin: true, canAdvance: false, canPause };
    case 'executing-action':
      return { canSpin: false, canAdvance: true, canPause };
    default:
      return { canSpin: false, canAdvance: false, canPause };
  }
}

function startGame(
  state: GameState,
  event: Extract<GameEvent, { type: 'START_GAME' }>,
): GameState {
  // EMPEZAR PARTIDA only starts the intro once, from the welcome screen. A
  // double dispatch (or a stale click) must not reset an already running game.
  if (state.phase !== 'welcome') return state;
  const configCheck = validateConfig(event.config);
  const actionCheck = validateActionsForStart(event.actions);
  const errors = [...configCheck.errors, ...actionCheck.errors];
  if (errors.length > 0) {
    return { ...state, error: errors[0] ?? 'Configuración inválida.' };
  }
  return {
    ...state,
    phase: 'intro',
    config: event.config,
    actions: sortActions(event.actions).map((action) => ({
      ...action,
      specific: [...action.specific],
    })),
    round: 1,
    player: 1,
    confirmedTurns: 0,
    elapsedActiveMs: 0,
    result: null,
    pendingEnd: false,
    paused: false,
    audioBlocked: false,
    turnToken: state.turnToken + 1,
    error: null,
  };
}

function requestSpin(
  state: GameState,
  event: Extract<GameEvent, { type: 'SPIN_REQUESTED' }>,
): GameState {
  if (state.paused) return state;
  if (state.phase !== 'awaiting-spin' && state.phase !== 'spin-again') return state;
  if (isTimeUp(state.config, state.elapsedActiveMs)) return finish(state);
  const action = pickAction(state.actions, event.random);
  if (!action) {
    return { ...state, error: 'No hay acciones activas para sortear.' };
  }
  const turnToken = state.turnToken + 1;
  const result: GameResult = {
    actionId: action.id,
    actionName: action.name,
    actionType: action.type,
    image: action.image,
    audio: action.audio,
    specific: [...action.specific],
    turnToken,
  };
  return {
    ...state,
    phase: 'spinning',
    result,
    turnToken,
    pendingEnd: false,
    error: null,
  };
}

function mainNarrationEnded(state: GameState): GameState {
  const result = state.result;
  if (!result) return state;
  const timeUp = state.pendingEnd || isTimeUp(state.config, state.elapsedActiveMs);
  if (result.actionType === 'repeat') {
    if (timeUp) return finish(state);
    return { ...state, phase: 'spin-again' };
  }
  // Normal and "lose turn" actions require a manual confirmation.
  return { ...state, phase: 'executing-action' };
}

function advanceTurn(state: GameState): GameState {
  if (state.paused || state.phase !== 'executing-action') return state;
  const advanced = advancePosition(state.config, {
    player: state.player,
    round: state.round,
    confirmedTurns: state.confirmedTurns,
  });
  const endedByTime =
    state.pendingEnd || isTimeUp(state.config, state.elapsedActiveMs);
  // On the final confirmation keep the last played round/player visible instead
  // of showing a "round 4" that was never played.
  if (endedByTime || roundsExhausted(state.config, advanced.confirmedTurns)) {
    return finish({
      ...state,
      confirmedTurns: advanced.confirmedTurns,
      result: null,
    });
  }
  return {
    ...state,
    ...advanced,
    phase: 'awaiting-spin',
    result: null,
    pendingEnd: false,
    turnToken: state.turnToken + 1,
  };
}

function tick(state: GameState, deltaMs: number): GameState {
  if (!isTimerRunning(state) || !isTimedPhase(state.phase)) return state;
  const elapsedActiveMs = state.elapsedActiveMs + Math.max(0, deltaMs);
  if (state.config.completionMode === 'rounds') {
    // Time does not finish a rounds-mode game, but elapsed is tracked for display.
    return { ...state, elapsedActiveMs };
  }
  const timeUp = isTimeUp(state.config, elapsedActiveMs);
  if (!timeUp) {
    return { ...state, elapsedActiveMs };
  }
  const effect = timeExpiryEffect(state.phase, true);
  if (effect === 'finish-now') {
    return finish({ ...state, elapsedActiveMs });
  }
  if (effect === 'pending-end') {
    return { ...state, elapsedActiveMs, pendingEnd: true };
  }
  return { ...state, elapsedActiveMs };
}

function restore(state: GameState, restored: GameState): GameState {
  // Never resume inside a spin or intro: show the pre-chosen result safely.
  let phase = restored.phase;
  if (phase === 'spinning') phase = 'narrating-main';
  if (phase === 'intro') phase = 'awaiting-spin';
  return {
    ...restored,
    actions: sortActions(restored.actions).map((action) => ({
      ...action,
      specific: [...action.specific],
    })),
    phase,
    paused: phase !== 'finished',
    error: null,
    turnToken: Math.max(state.turnToken, restored.turnToken),
  };
}

export function gameReducer(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'START_GAME':
      return startGame(state, event);
    case 'INTRO_COMPLETE':
      if (state.phase !== 'intro') return state;
      return { ...state, phase: 'awaiting-spin' };
    case 'SPIN_REQUESTED':
      return requestSpin(state, event);
    case 'SPIN_ANIMATION_ENDED':
      if (state.phase !== 'spinning' || event.turnToken !== state.turnToken) {
        return state;
      }
      return { ...state, phase: 'narrating-main' };
    case 'MAIN_NARRATION_ENDED':
      if (state.phase !== 'narrating-main' || event.turnToken !== state.turnToken) {
        return state;
      }
      return mainNarrationEnded(state);
    case 'ADVANCE_TURN':
      return advanceTurn(state);
    case 'TICK':
      return tick(state, event.deltaMs);
    case 'PAUSE':
      if (state.phase === 'welcome' || state.phase === 'finished') return state;
      return { ...state, paused: true };
    case 'RESUME':
      return state.paused ? { ...state, paused: false } : state;
    case 'SET_VOICE_VOLUME':
      return {
        ...state,
        config: { ...state.config, voiceVolume: clampVolume(event.volume) },
      };
    case 'SET_MUSIC_VOLUME':
      return {
        ...state,
        config: { ...state.config, musicVolume: clampVolume(event.volume) },
      };
    case 'SET_SFX_VOLUME':
      return {
        ...state,
        config: { ...state.config, sfxVolume: clampVolume(event.volume) },
      };
    case 'AUDIO_BLOCKED':
      return { ...state, audioBlocked: true, error: event.message };
    case 'AUDIO_REACTIVATED':
      return {
        ...state,
        audioBlocked: false,
        error: state.audioBlocked ? null : state.error,
      };
    case 'RESTORE':
      return restore(state, event.state);
    case 'NEW_GAME':
      return {
        ...createInitialState(state.config, state.actions),
        turnToken: state.turnToken + 1,
      };
    case 'NOTE_ERROR':
      return { ...state, error: event.message };
    default:
      return state;
  }
}

export function remainingForDisplay(state: GameState): number {
  const total = Math.max(0, Math.round(state.config.durationMinutes * 60_000));
  return Math.max(0, total - state.elapsedActiveMs);
}

export function elapsedForDisplay(state: GameState): number {
  return Math.max(0, state.elapsedActiveMs);
}

export function activeActionCount(state: GameState): number {
  return activeActions(state.actions).length;
}
