/**
 * Final-stretch rules and courtesy timings.
 *
 * The final stretch is announced once per match with up to three one-time
 * warnings (last round, last turn, last-minute). Each warning is tracked by a
 * boolean so it can never replay within the same match, including after a
 * recovery. The courtesy margin is the window after a main narration during
 * which the organizer can accelerate the turn with "Siguiente jugador"; if the
 * window elapses, the turn closes automatically.
 *
 * Courtesy durations are keyed by the frozen factory action ID (never the
 * editable name or list position). Custom actions use a neutral default.
 */

import type { CompletionMode } from './session';

export type FinalStretchWarning = 'lastRound' | 'lastTurn' | 'lastMinute';

export interface FinalStretchWarnings {
  lastRound: boolean;
  lastTurn: boolean;
  lastMinute: boolean;
}

/** The last-minute warning covers the final 60 seconds of a timed match. */
export const LAST_MINUTE_MS = 60_000;

/** Fallback courtesy margin for custom actions and unknown IDs. */
export const DEFAULT_COURTESY_MS = 10_000;

/**
 * Courtesy margins, counted from the end of the main narration. The organizer
 * may shorten the wait with "Siguiente jugador"; the narration itself is never
 * cut because the advance control only exists after it ends.
 */
export const COURTESY_MS_BY_ACTION: Readonly<Record<string, number>> = {
  // 2 seconds: short, self-contained resolutions.
  'pierdes-turno': 2_000,
  'cambio-sentido': 2_000,
  'salta-siguiente': 2_000,
  'abre-regalo': 2_000,
  'bloquea-regalo': 2_000,
  congelado: 2_000,
  // 10 seconds: physical exchanges the table needs to coordinate.
  'cambia-regalo': 10_000,
  'todos-derecha': 10_000,
  'todos-izquierda': 10_000,
  'roba-abierto': 10_000,
  'roba-cerrado': 10_000,
  'rompe-escudo': 10_000,
  // 15 seconds: multi-player or multi-step exchanges.
  'intercambia-otros': 15_000,
  'triple-cambio': 15_000,
  'efecto-domino': 15_000,
  'poder-decidir': 15_000,
  // 25 seconds: the longest physical resolutions.
  duelo: 25_000,
  'publico-decide': 25_000,
  terremoto: 25_000,
};

export function createFinalStretchWarnings(): FinalStretchWarnings {
  return { lastRound: false, lastTurn: false, lastMinute: false };
}

/** Coerces persisted or partial data into a safe warning map. */
export function normalizeFinalStretchWarnings(
  value?: Partial<FinalStretchWarnings> | null,
): FinalStretchWarnings {
  return {
    lastRound: value?.lastRound === true,
    lastTurn: value?.lastTurn === true,
    lastMinute: value?.lastMinute === true,
  };
}

/** True once any final-stretch warning has been delivered. */
export function finalStretchActive(warnings: FinalStretchWarnings): boolean {
  return warnings.lastRound || warnings.lastTurn || warnings.lastMinute;
}

/** Fixed delivery order when several warnings become due together. */
export const FINAL_STRETCH_ORDER: readonly FinalStretchWarning[] = [
  'lastRound',
  'lastTurn',
  'lastMinute',
];

export interface FinalStretchContext {
  completionMode: CompletionMode;
  /** Displayed round (1-based, clamped to the configured rounds). */
  round: number;
  /** Configured rounds. */
  rounds: number;
  /** Resolved slots so far (played and skipped). */
  confirmedTurns: number;
  /** Configured total slots: players x rounds. */
  totalTurns: number;
  /** Remaining active time in milliseconds. */
  remainingMs: number;
  /** Configured duration in milliseconds. */
  durationMs: number;
}

/**
 * Returns the warnings that are due now and not yet delivered.
 *
 * - `lastRound` and `lastTurn` require a round-based completion (`rounds` or
 *   combined `first`); `time` mode has no round/turn target.
 * - `lastMinute` requires a timed completion (`time` or `first`); `rounds` mode
 *   ignores the clock for completion.
 */
export function dueFinalStretchWarnings(
  warnings: FinalStretchWarnings,
  context: FinalStretchContext,
): FinalStretchWarning[] {
  const roundBased = context.completionMode !== 'time';
  const timeBased = context.completionMode !== 'rounds';
  const due: FinalStretchWarning[] = [];

  if (roundBased && !warnings.lastRound && context.round >= context.rounds) {
    due.push('lastRound');
  }
  if (
    roundBased &&
    !warnings.lastTurn &&
    context.confirmedTurns >= Math.max(0, context.totalTurns - 1)
  ) {
    due.push('lastTurn');
  }
  if (
    timeBased &&
    !warnings.lastMinute &&
    context.remainingMs > 0 &&
    context.remainingMs <= LAST_MINUTE_MS
  ) {
    due.push('lastMinute');
  }
  return due;
}

/**
 * Courtesy margin for a resolved action, counted from the end of its main
 * narration. Repeat actions never reach this path (they spin again instead).
 */
export function courtesyMs(actionId: string | null | undefined): number {
  if (!actionId) return DEFAULT_COURTESY_MS;
  return COURTESY_MS_BY_ACTION[actionId] ?? DEFAULT_COURTESY_MS;
}
