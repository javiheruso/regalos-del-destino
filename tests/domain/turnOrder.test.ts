import { describe, expect, it } from 'vitest';
import {
  allRoundsComplete,
  displayRound,
  nextPlayerIndex,
  roundProgress,
  skipTargetIndex,
  totalSlots,
} from '../../src/domain/turnOrder';

describe('positional turn order', () => {
  it('advances to the next seat in the given direction', () => {
    expect(nextPlayerIndex(0, 1, 4)).toBe(1);
    expect(nextPlayerIndex(0, -1, 4)).toBe(3);
    expect(nextPlayerIndex(3, 1, 4)).toBe(0);
    expect(nextPlayerIndex(0, -1, 4)).toBe(3);
  });

  it('follows P9 with P8 when reversing, even if P8 already played', () => {
    // 0-based index 8 is P9 of 15; reverse goes to index 7 (P8). There is no
    // quota filter, so having played before never removes a seat from order.
    expect(nextPlayerIndex(8, -1, 15)).toBe(7);
    expect(nextPlayerIndex(7, -1, 15)).toBe(6);
    expect(nextPlayerIndex(0, -1, 15)).toBe(14);
  });

  it('skips the next positional seat and never targets the resolved player', () => {
    expect(skipTargetIndex(0, 1, 4)).toBe(1);
    expect(skipTargetIndex(0, -1, 4)).toBe(3);
    expect(skipTargetIndex(8, -1, 15)).toBe(7);
    // With two players the skip consumes the other seat, then the current
    // player is next again.
    expect(skipTargetIndex(0, 1, 2)).toBe(1);
    expect(nextPlayerIndex(1, 1, 2)).toBe(0);
  });

  it('ignores a skip when there is no second seat', () => {
    expect(skipTargetIndex(0, 1, 1)).toBeNull();
  });
});

describe('round progress and display', () => {
  it('counts effective slots consumed in the current round', () => {
    expect(roundProgress(0, 4)).toBe(0);
    expect(roundProgress(1, 4)).toBe(1);
    expect(roundProgress(3, 4)).toBe(3);
    // Completing a round resets the in-round progress.
    expect(roundProgress(4, 4)).toBe(0);
    expect(roundProgress(5, 4)).toBe(1);
    // A skip consumes two slots in one resolution; both count.
    expect(roundProgress(2, 4)).toBe(2);
  });

  it('derives the displayed round from consumed slots, clamped to rounds', () => {
    expect(displayRound(0, 4, 3)).toBe(1);
    expect(displayRound(3, 4, 3)).toBe(1);
    expect(displayRound(4, 4, 3)).toBe(2);
    expect(displayRound(7, 4, 3)).toBe(2);
    expect(displayRound(8, 4, 3)).toBe(3);
    expect(displayRound(11, 4, 3)).toBe(3);
    expect(displayRound(12, 4, 3)).toBe(3);
  });

  it('keeps the time-mode round informational and clamped', () => {
    expect(displayRound(40, 4, 3)).toBe(3);
    expect(roundProgress(40, 4)).toBe(0);
  });

  it('completes when every configured effective slot was consumed', () => {
    expect(totalSlots(4, 3)).toBe(12);
    expect(allRoundsComplete(11, 4, 3)).toBe(false);
    expect(allRoundsComplete(12, 4, 3)).toBe(true);
    expect(allRoundsComplete(13, 4, 3)).toBe(true);
    expect(allRoundsComplete(0, 0, 0)).toBe(false);
  });
});
