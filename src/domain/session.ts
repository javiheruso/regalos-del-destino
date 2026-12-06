/** Pure session configuration, turn math and time-expiry policy. */

export type CompletionMode = 'rounds' | 'time' | 'first';

export interface CommentToggles {
  spin: boolean;
  specific: boolean;
  generic: boolean;
}

export interface SessionConfig {
  players: number;
  rounds: number;
  durationMinutes: number;
  completionMode: CompletionMode;
  /** Visual spin animation duration. */
  spinDurationMs: number;
  /** Delay after the main narration before a specific comment. */
  specificDelayMs: number;
  /** Delay between generic waiting comments. */
  genericDelayMs: number;
  comments: CommentToggles;
  voiceVolume: number;
  musicVolume: number;
  sfxVolume: number;
}

export const DEFAULT_CONFIG: SessionConfig = {
  players: 16,
  rounds: 3,
  durationMinutes: 30,
  completionMode: 'rounds',
  spinDurationMs: 5000,
  specificDelayMs: 5000,
  genericDelayMs: 12000,
  comments: { spin: true, specific: true, generic: true },
  voiceVolume: 1,
  musicVolume: 0.25,
  sfxVolume: 0.45,
};

/** Phases that consume real active time (intro and pause are excluded). */
export type TimedPhase =
  | 'awaiting-spin'
  | 'spinning'
  | 'narrating-main'
  | 'executing-action'
  | 'spin-again';

export type TimeExpiryEffect = 'none' | 'finish-now' | 'pending-end';

export function durationMs(config: SessionConfig): number {
  return Math.max(0, Math.round(config.durationMinutes * 60_000));
}

export function remainingMs(config: SessionConfig, elapsedActiveMs: number): number {
  return Math.max(0, durationMs(config) - Math.max(0, elapsedActiveMs));
}

export function isTimeUp(config: SessionConfig, elapsedActiveMs: number): boolean {
  return config.completionMode !== 'rounds' && elapsedActiveMs >= durationMs(config);
}

/**
 * Time-expiry policy (PROJECT_SPEC §6, carried as a reviewable assumption):
 * - waiting for a normal spin: close immediately;
 * - during spin/narration/action: mark a pending end and close after the turn;
 * - waiting to spin again: close immediately (the main narration already ended).
 */
export function timeExpiryEffect(
  phase: TimedPhase,
  timeUp: boolean,
): TimeExpiryEffect {
  if (!timeUp) return 'none';
  if (phase === 'awaiting-spin' || phase === 'spin-again') return 'finish-now';
  return 'pending-end';
}

export interface TurnPosition {
  player: number;
  round: number;
  confirmedTurns: number;
}

export function totalTurns(config: SessionConfig): number {
  return Math.max(1, config.players) * Math.max(1, config.rounds);
}

export function initialPosition(): TurnPosition {
  return { player: 1, round: 1, confirmedTurns: 0 };
}

/**
 * Confirms one turn. Only "SIGUIENTE JUGADOR" calls this; a repeated spin does
 * not change any counter. The caller decides whether the game finishes.
 */
export function advancePosition(
  config: SessionConfig,
  current: TurnPosition,
): TurnPosition {
  const confirmedTurns = current.confirmedTurns + 1;
  let player = current.player + 1;
  let round = current.round;
  if (player > config.players) {
    player = 1;
    round += 1;
  }
  if (config.completionMode === 'time') {
    // In time mode the round counter is informational; keep it in range.
    round = Math.min(round, config.rounds);
  }
  return { player, round, confirmedTurns };
}

export function roundsExhausted(
  config: SessionConfig,
  confirmedTurns: number,
): boolean {
  return config.completionMode !== 'time' && confirmedTurns >= totalTurns(config);
}

export interface ConfigValidation {
  valid: boolean;
  errors: string[];
}

export function validateConfig(config: SessionConfig): ConfigValidation {
  const errors: string[] = [];
  if (!Number.isInteger(config.players) || config.players < 2) {
    errors.push('El número de jugadores debe ser un entero mayor o igual que 2.');
  }
  if (!Number.isInteger(config.rounds) || config.rounds < 1) {
    errors.push('El número de rondas debe ser un entero mayor o igual que 1.');
  }
  if (!Number.isFinite(config.durationMinutes) || config.durationMinutes <= 0) {
    errors.push('La duración debe ser mayor que 0 minutos.');
  }
  if (!['rounds', 'time', 'first'].includes(config.completionMode)) {
    errors.push('Modo de finalización no válido.');
  }
  if (!Number.isFinite(config.spinDurationMs) || config.spinDurationMs <= 0) {
    errors.push('La duración del giro debe ser positiva.');
  }
  if (!Number.isFinite(config.specificDelayMs) || config.specificDelayMs < 0) {
    errors.push('El intervalo de comentario específico no es válido.');
  }
  if (!Number.isFinite(config.genericDelayMs) || config.genericDelayMs < 0) {
    errors.push('El intervalo de comentarios genéricos no es válido.');
  }
  if (config.voiceVolume < 0 || config.voiceVolume > 1) {
    errors.push('El volumen de voz debe estar entre 0 y 1.');
  }
  if (config.musicVolume < 0 || config.musicVolume > 1) {
    errors.push('El volumen de música debe estar entre 0 y 1.');
  }
  if (config.sfxVolume < 0 || config.sfxVolume > 1) {
    errors.push('El volumen de efectos debe estar entre 0 y 1.');
  }
  return { valid: errors.length === 0, errors };
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
