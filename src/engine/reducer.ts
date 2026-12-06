import {
  activeActions,
  createFactoryActions,
  pickAction,
  pickWeightedAction,
  sortActions,
} from '../domain/actions';
import {
  clampVolume,
  DEFAULT_CONFIG,
  isTimeUp,
  timeExpiryEffect,
  validateConfig,
  type SessionConfig,
  type TimedPhase,
} from '../domain/session';
import { validateActionsForStart } from '../domain/actionEditing';
import { isBoundaryReached } from '../domain/phases';
import {
  allRoundsComplete,
  displayRound,
  nextPlayerIndex,
  skipTargetIndex,
  totalSlots,
  type TurnDirection,
} from '../domain/turnOrder';
import {
  createFinalStretchWarnings,
  normalizeFinalStretchWarnings,
} from '../domain/finalStretch';
import type {
  ActiveFreeze,
  Controls,
  GameEvent,
  GameResult,
  GameState,
} from './types';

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
    direction: 1,
    activeFreeze: null,
    segment: 'discovery',
    pendingSegment: null,
    openingDone: !config.phasesEnabled,
    openingRestored: false,
    finalStretchWarnings: createFinalStretchWarnings(),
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

/** The clock runs only during active game phases; intro, pause and opening stop it. */
export function isTimerRunning(state: GameState): boolean {
  return !state.paused && isTimedPhase(state.phase);
}

export function selectControls(state: GameState): Controls {
  // Pause is offered only between audio/animation steps, never mid-spin,
  // mid-narration or during the scripted collective opening.
  const canPause =
    state.phase === 'awaiting-spin' ||
    state.phase === 'executing-action' ||
    state.phase === 'spin-again';
  // The terminal action is the one that ends the match. Only its courtesy
  // timer may close it, so the manual game controls stay disabled even though
  // the turn is still being displayed.
  const terminal = state.phase === 'executing-action' && turnEndsMatch(state);
  if (state.paused) {
    return {
      canSpin: false,
      canAdvance: false,
      canPause,
      canEndOpening: false,
      canBreakFreeze: false,
      terminal,
    };
  }
  switch (state.phase) {
    case 'awaiting-spin':
    case 'spin-again':
      return {
        canSpin: true,
        canAdvance: false,
        canPause,
        canEndOpening: false,
        canBreakFreeze: false,
        terminal,
      };
    case 'executing-action':
      return {
        canSpin: false,
        canAdvance: !terminal,
        canPause,
        canEndOpening: false,
        canBreakFreeze:
          !terminal &&
          state.result?.actionEffect === 'break-shield' &&
          state.activeFreeze !== null,
        terminal,
      };
    case 'collective-opening':
      return {
        canSpin: false,
        canAdvance: false,
        canPause: false,
        canEndOpening: true,
        canBreakFreeze: false,
        terminal,
      };
    default:
      return {
        canSpin: false,
        canAdvance: false,
        canPause,
        canEndOpening: false,
        canBreakFreeze: false,
        terminal,
      };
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
  const actionCheck = validateActionsForStart(event.actions, event.config);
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
      weights: { ...action.weights },
      specific: [...action.specific],
    })),
    round: 1,
    player: 1,
    confirmedTurns: 0,
    direction: 1,
    activeFreeze: null,
    segment: 'discovery',
    pendingSegment: null,
    openingDone: !event.config.phasesEnabled,
    openingRestored: false,
    finalStretchWarnings: createFinalStretchWarnings(),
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
  const action = state.config.phasesEnabled
    ? pickWeightedAction(state.actions, state.segment, event.random)
    : pickAction(state.actions, event.random);
  if (!action) {
    return {
      ...state,
      error: state.config.phasesEnabled
        ? 'La fase actual no tiene acciones con peso.'
        : 'No hay acciones activas para sortear.',
    };
  }
  const turnToken = state.turnToken + 1;
  const result: GameResult = {
    actionId: action.id,
    actionName: action.name,
    actionType: action.type,
    actionEffect: action.effect,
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

interface ResolvedTurn {
  confirmedTurns: number;
  round: number;
  direction: TurnDirection;
  activeFreeze: ActiveFreeze | null;
  nextIndex: number;
  endedByTime: boolean;
  completed: boolean;
}

/**
 * Pure projection of confirming the current action.
 *
 * Order matters for the freeze counter: decrement any pre-existing freeze first,
 * then apply a newly drawn freeze, so the activating turn never reduces the
 * fresh counter. The freeze ticks once for the played turn; a skipped slot
 * counts toward round progress but is not a played turn, so it does not tick.
 */
function resolveTurn(state: GameState, breakFreeze: boolean): ResolvedTurn {
  const result = state.result;
  const { config } = state;
  const players = config.players;
  const resolvedIndex = clampIndex(state.player - 1, players);

  // 1. The played turn consumes one effective slot.
  let confirmedTurns = normalizeConfirmedTurns(state.confirmedTurns) + 1;

  // 2. Decrement the pre-existing freeze for this completed effective turn.
  let activeFreeze: ActiveFreeze | null = state.activeFreeze
    ? { remaining: state.activeFreeze.remaining - 1 }
    : null;
  if (activeFreeze && activeFreeze.remaining <= 0) activeFreeze = null;

  // 3. Apply the action effect.
  let direction: TurnDirection = state.direction;
  let nextStartIndex = resolvedIndex;
  switch (result?.actionEffect) {
    case 'reverse-direction':
      direction = direction === 1 ? -1 : 1;
      break;
    case 'skip-next': {
      const target = skipTargetIndex(resolvedIndex, direction, players);
      if (target !== null) {
        // A skipped slot counts toward progress and rounds but is not played,
        // so it does not decrement the freeze counter.
        confirmedTurns += 1;
        nextStartIndex = target;
      }
      break;
    }
    case 'freeze':
      // Replace/reset any freeze after step 2, so its own turn never counts.
      activeFreeze = { remaining: config.freezeTurns };
      break;
    case 'break-shield':
      if (breakFreeze && activeFreeze) activeFreeze = null;
      break;
    default:
      break;
  }

  // Round-based modes are bounded by `players x rounds`; time mode keeps
  // counting because its round display is informational.
  const bounded = config.completionMode !== 'time';
  if (bounded) {
    confirmedTurns = Math.min(
      totalSlots(players, config.rounds),
      confirmedTurns,
    );
  }

  const round = displayRound(confirmedTurns, players, config.rounds);
  const endedByTime = state.pendingEnd || isTimeUp(config, state.elapsedActiveMs);
  const completed =
    bounded && allRoundsComplete(confirmedTurns, players, config.rounds);
  const nextIndex = nextPlayerIndex(nextStartIndex, direction, players);
  return {
    confirmedTurns,
    round,
    direction,
    activeFreeze,
    nextIndex,
    endedByTime,
    completed,
  };
}

/**
 * True when confirming the current executing action would end the match. Used
 * to omit secondary comments during the final action and to keep the engine and
 * audio driver in agreement without duplicating turn math.
 */
export function turnEndsMatch(state: GameState): boolean {
  if (state.phase !== 'executing-action' || !state.result) return false;
  const resolved = resolveTurn(state, false);
  return resolved.endedByTime || resolved.completed;
}

/** Confirms an `executing-action` turn (manual accelerator or courtesy close). */
function advanceTurn(
  state: GameState,
  event: Extract<GameEvent, { type: 'ADVANCE_TURN' }>,
): GameState {
  if (state.paused || state.phase !== 'executing-action') return state;
  if (!state.result) return state;
  const { config } = state;
  const resolved = resolveTurn(state, Boolean(event.breakFreeze));
  const {
    confirmedTurns,
    round,
    direction,
    activeFreeze,
    nextIndex,
    endedByTime,
    completed,
  } = resolved;
  // The terminal action is closed by its courtesy timer alone. If a stale or
  // programmatic manual advance arrives, ignore it until the automatic close.
  const endsMatch = endedByTime || completed;
  if (endsMatch && !event.automatic) return state;

  // The game ends when the configured limit is reached. Keep the just-played
  // player/round visible instead of an unplayed next round.
  if (endsMatch) {
    return finish({
      ...state,
      confirmedTurns,
      round,
      direction,
      activeFreeze,
      result: null,
    });
  }

  let pendingSegment = state.pendingSegment;
  if (
    config.phasesEnabled &&
    !state.openingDone &&
    pendingSegment === null &&
    isBoundaryReached({
      mode: config.completionMode,
      players: config.players,
      rounds: config.rounds,
      confirmedTurns,
      elapsedMs: state.elapsedActiveMs,
      durationMs: Math.round(config.durationMinutes * 60_000),
    })
  ) {
    pendingSegment = 'conquest';
  }

  const phase = pendingSegment === 'conquest' ? 'collective-opening' : 'awaiting-spin';

  return {
    ...state,
    phase,
    player: nextIndex + 1,
    round,
    direction,
    confirmedTurns,
    activeFreeze,
    pendingSegment,
    result: null,
    pendingEnd: false,
    turnToken: state.turnToken + 1,
  };
}

function collectiveOpeningEnded(state: GameState): GameState {
  if (state.phase !== 'collective-opening') return state;
  const endedByTime =
    state.pendingEnd || isTimeUp(state.config, state.elapsedActiveMs);
  if (endedByTime) {
    return finish({
      ...state,
      segment: 'conquest',
      pendingSegment: null,
      openingDone: true,
      openingRestored: false,
    });
  }
  return {
    ...state,
    phase: 'awaiting-spin',
    segment: 'conquest',
    pendingSegment: null,
    openingDone: true,
    openingRestored: false,
    pendingEnd: false,
    // The explicit confirmation is the resume gesture: a restored opening
    // (which starts paused) continues coherently without a second "Reanudar".
    paused: false,
    turnToken: state.turnToken + 1,
  };
}

function tick(state: GameState, deltaMs: number): GameState {
  if (!isTimerRunning(state) || !isTimedPhase(state.phase)) return state;
  const elapsedActiveMs = state.elapsedActiveMs + Math.max(0, deltaMs);
  if (state.config.completionMode === 'rounds') {
    // Time does not finish a rounds-mode game; rounds drive the phase boundary.
    return { ...state, elapsedActiveMs };
  }
  const timeUp = isTimeUp(state.config, elapsedActiveMs);

  let pendingSegment = state.pendingSegment;
  if (
    state.config.phasesEnabled &&
    !state.openingDone &&
    pendingSegment === null &&
    isBoundaryReached({
      mode: state.config.completionMode,
      players: state.config.players,
      rounds: state.config.rounds,
      confirmedTurns: state.confirmedTurns,
      elapsedMs: elapsedActiveMs,
      durationMs: Math.round(state.config.durationMinutes * 60_000),
    })
  ) {
    pendingSegment = 'conquest';
  }

  if (!timeUp) {
    // The boundary can be reached while idle between turns in time/first mode.
    // That is a safe point, so open immediately instead of waiting a turn.
    if (pendingSegment === 'conquest' && state.phase === 'awaiting-spin') {
      return {
        ...state,
        phase: 'collective-opening',
        elapsedActiveMs,
        pendingSegment,
        turnToken: state.turnToken + 1,
      };
    }
    return { ...state, elapsedActiveMs, pendingSegment };
  }

  const effect = timeExpiryEffect(state.phase, true);
  if (effect === 'finish-now') {
    return finish({ ...state, elapsedActiveMs });
  }
  if (effect === 'pending-end') {
    return { ...state, elapsedActiveMs, pendingEnd: true, pendingSegment };
  }
  return { ...state, elapsedActiveMs, pendingSegment };
}

function normalizeConfirmedTurns(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function clampIndex(index: number, players: number): number {
  if (players <= 0) return 0;
  return Math.min(players - 1, Math.max(0, index));
}

function clampPlayer(player: number, players: number): number {
  return clampIndex((Number.isFinite(player) ? Math.trunc(player) : 1) - 1, players) + 1;
}

function restore(state: GameState, restored: GameState): GameState {
  // Never resume inside a spin or intro: show the pre-chosen result safely.
  let phase = restored.phase;
  if (phase === 'spinning') phase = 'narrating-main';
  if (phase === 'intro') phase = 'awaiting-spin';
  const config = restored.config;
  const players = Math.max(1, config.players);
  let confirmedTurns = normalizeConfirmedTurns(restored.confirmedTurns);
  if (config.completionMode !== 'time') {
    confirmedTurns = Math.min(
      totalSlots(players, config.rounds),
      confirmedTurns,
    );
  }
  const isOpening = phase === 'collective-opening';
  return {
    ...restored,
    actions: sortActions(restored.actions).map((action) => ({
      ...action,
      weights: { ...action.weights },
      specific: [...action.specific],
    })),
    phase,
    config,
    player: clampPlayer(restored.player, players),
    confirmedTurns,
    round: displayRound(confirmedTurns, players, config.rounds),
    direction: restored.direction === -1 ? -1 : 1,
    activeFreeze:
      restored.activeFreeze && restored.activeFreeze.remaining > 0
        ? { remaining: restored.activeFreeze.remaining }
        : null,
    segment: isOpening ? 'discovery' : restored.segment,
    pendingSegment: isOpening ? 'conquest' : restored.pendingSegment,
    openingDone: isOpening ? false : restored.openingDone,
    openingRestored: isOpening,
    // A missing field from an older v2 record normalizes to "not delivered".
    finalStretchWarnings: normalizeFinalStretchWarnings(
      restored.finalStretchWarnings,
    ),
    // A restored opening keeps the timer paused until explicit confirmation and
    // never replays its narration automatically.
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
    case 'COLLECTIVE_OPENING_ENDED':
      return collectiveOpeningEnded(state);
    case 'FINAL_STRETCH_WARNING_PLAYED':
      if (state.finalStretchWarnings[event.warning]) return state;
      return {
        ...state,
        finalStretchWarnings: {
          ...state.finalStretchWarnings,
          [event.warning]: true,
        },
      };
    case 'ADVANCE_TURN':
      return advanceTurn(state, event);
    case 'TICK':
      return tick(state, event.deltaMs);
    case 'PAUSE':
      if (state.phase === 'welcome' || state.phase === 'finished') return state;
      // The collective opening is a scripted narration; it is not pausable.
      if (state.phase === 'collective-opening') return state;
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
