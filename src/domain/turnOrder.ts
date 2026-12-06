/**
 * Pure positional turn-order accounting for V2.
 *
 * Seats are visited positionally in the current direction. There are no
 * per-player quotas, so a reversal never skips a seat because that player has
 * already acted: with a reverse direction, P9 is followed by P8 even if P8
 * already played.
 *
 * Progress is measured in consumed effective slots and is independent of
 * direction and skip:
 * - every played turn consumes the current player's slot;
 * - a skipped slot consumes the next seat's slot without a draw;
 * - a repeat spin consumes no slot.
 *
 * Round progress is the number of effective slots already consumed in the
 * current round (`confirmedTurns % players`). The displayed round is
 * `1 + floor(confirmedTurns / players)`, clamped to the configured rounds.
 *
 * Player indices are 0-based internally; the reducer converts to 1-based
 * display values.
 */

export type TurnDirection = 1 | -1;
export type TurnMode = 'rounds' | 'time' | 'first';

export function totalSlots(players: number, rounds: number): number {
  return Math.max(1, players) * Math.max(1, rounds);
}

function stepIndex(
  index: number,
  direction: TurnDirection,
  length: number,
): number {
  return (index + direction + length) % length;
}

/** Next seat in the current direction; positional, with no quota filtering. */
export function nextPlayerIndex(
  index: number,
  direction: TurnDirection,
  players: number,
): number {
  const length = Math.max(1, players);
  const current = Math.min(length - 1, Math.max(0, Math.trunc(index)));
  return stepIndex(current, direction, length);
}

/**
 * Seat consumed by `salta-siguiente`: the next positional seat in the current
 * direction. The resolved player cannot skip themselves because the target is
 * always one seat away (valid configs have at least two players).
 */
export function skipTargetIndex(
  resolvedIndex: number,
  direction: TurnDirection,
  players: number,
): number | null {
  if (players < 2) return null;
  return nextPlayerIndex(resolvedIndex, direction, players);
}

/** Effective slots consumed in the current round. */
export function roundProgress(confirmedTurns: number, players: number): number {
  const size = Math.max(1, players);
  const turns = Math.max(0, Math.trunc(confirmedTurns));
  return turns % size;
}

/** Displayed round: `1 + completed rounds`, clamped to the configured total. */
export function displayRound(
  confirmedTurns: number,
  players: number,
  rounds: number,
): number {
  const size = Math.max(1, players);
  const turns = Math.max(0, Math.trunc(confirmedTurns));
  const completedRounds = Math.floor(turns / size);
  return Math.min(Math.max(1, rounds), Math.max(1, 1 + completedRounds));
}

/** Rounds/first completion: every configured effective slot was consumed. */
export function allRoundsComplete(
  confirmedTurns: number,
  players: number,
  rounds: number,
): boolean {
  return Math.max(0, confirmedTurns) >= totalSlots(players, rounds);
}
