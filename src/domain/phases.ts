/**
 * Pure phase-boundary math for the two-segment V2 match.
 *
 * The boundary is the first point at or after 40%. With integer turn slots the
 * realized discovery share can be slightly above 40%; the engine never invents
 * fractional turns.
 */

import type { CompletionMode } from './session';

export type Segment = 'discovery' | 'conquest';

export const DISCOVERY_FRACTION = 0.4;

/** Number of resolved slots that closes the discovery segment in rounds mode. */
export function roundsBoundary(players: number, rounds: number): number {
  const total = Math.max(1, players) * Math.max(1, rounds);
  return Math.ceil(total * DISCOVERY_FRACTION);
}

/** Active elapsed time that closes the discovery segment in time mode. */
export function timeBoundaryMs(durationMinutes: number): number {
  return Math.ceil(Math.max(0, durationMinutes) * 60_000 * DISCOVERY_FRACTION);
}

/**
 * True once the governing progress metric has reached 40%.
 *
 * - `rounds`: resolved slots / total slots.
 * - `time`: active elapsed time / configured duration.
 * - `first`: whichever of the two progresses further.
 */
export function isBoundaryReached(params: {
  mode: CompletionMode;
  players: number;
  rounds: number;
  confirmedTurns: number;
  elapsedMs: number;
  durationMs: number;
}): boolean {
  const { mode, players, rounds, confirmedTurns, elapsedMs, durationMs } = params;
  const totalSlots = Math.max(1, players) * Math.max(1, rounds);
  const turnRatio = Math.max(0, confirmedTurns) / totalSlots;
  const timeRatio = durationMs > 0 ? Math.max(0, elapsedMs) / durationMs : 0;

  if (mode === 'rounds') return turnRatio >= DISCOVERY_FRACTION;
  if (mode === 'time') return timeRatio >= DISCOVERY_FRACTION;
  return Math.max(turnRatio, timeRatio) >= DISCOVERY_FRACTION;
}
