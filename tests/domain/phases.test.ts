import { describe, expect, it } from 'vitest';
import {
  isBoundaryReached,
  roundsBoundary,
  timeBoundaryMs,
} from '../../src/domain/phases';

describe('phase boundary math', () => {
  it('uses the first slot at or after 40% in rounds mode', () => {
    expect(roundsBoundary(4, 3)).toBe(5); // ceil(4.8)
    expect(roundsBoundary(16, 3)).toBe(20); // ceil(19.2)
    expect(roundsBoundary(2, 1)).toBe(1); // ceil(0.8)
  });

  it('uses 40% of the configured duration in time mode', () => {
    expect(timeBoundaryMs(30)).toBe(720_000);
    expect(timeBoundaryMs(10)).toBe(240_000);
  });

  it('reaches the boundary on the first slot at or after 40%', () => {
    expect(
      isBoundaryReached({
        mode: 'rounds',
        players: 4,
        rounds: 3,
        confirmedTurns: 4,
        elapsedMs: 0,
        durationMs: 1_800_000,
      }),
    ).toBe(false);
    expect(
      isBoundaryReached({
        mode: 'rounds',
        players: 4,
        rounds: 3,
        confirmedTurns: 5,
        elapsedMs: 0,
        durationMs: 1_800_000,
      }),
    ).toBe(true);
  });

  it('uses elapsed time in time mode', () => {
    expect(
      isBoundaryReached({
        mode: 'time',
        players: 4,
        rounds: 3,
        confirmedTurns: 0,
        elapsedMs: 719_999,
        durationMs: 1_800_000,
      }),
    ).toBe(false);
    expect(
      isBoundaryReached({
        mode: 'time',
        players: 4,
        rounds: 3,
        confirmedTurns: 0,
        elapsedMs: 720_000,
        durationMs: 1_800_000,
      }),
    ).toBe(true);
  });

  it('uses whichever metric progresses further in first mode', () => {
    const base = {
      mode: 'first' as const,
      players: 4,
      rounds: 3,
      durationMs: 1_800_000,
    };
    // Only 5 minutes elapsed, but five slots already crossed the turn metric.
    expect(
      isBoundaryReached({
        ...base,
        confirmedTurns: 5,
        elapsedMs: 300_000,
      }),
    ).toBe(true);
    // Only ten slots (below 40%), but twelve minutes crossed the time metric.
    expect(
      isBoundaryReached({
        ...base,
        confirmedTurns: 10,
        elapsedMs: 720_000,
      }),
    ).toBe(true);
    expect(
      isBoundaryReached({
        ...base,
        confirmedTurns: 4,
        elapsedMs: 300_000,
      }),
    ).toBe(false);
  });
});
