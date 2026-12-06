import { describe, expect, it } from 'vitest';
import {
  COURTESY_MS_BY_ACTION,
  DEFAULT_COURTESY_MS,
  LAST_MINUTE_MS,
  courtesyMs,
  createFinalStretchWarnings,
  dueFinalStretchWarnings,
  finalStretchActive,
  normalizeFinalStretchWarnings,
  type FinalStretchContext,
} from '../../src/domain/finalStretch';

function context(patch: Partial<FinalStretchContext> = {}): FinalStretchContext {
  return {
    completionMode: 'rounds',
    round: 1,
    rounds: 3,
    confirmedTurns: 0,
    totalTurns: 9,
    remainingMs: 600_000,
    durationMs: 1_800_000,
    ...patch,
  };
}

describe('courtesy margins', () => {
  it('maps the approved factory action durations', () => {
    expect(courtesyMs('pierdes-turno')).toBe(2_000);
    expect(courtesyMs('cambio-sentido')).toBe(2_000);
    expect(courtesyMs('abre-regalo')).toBe(2_000);
    expect(courtesyMs('cambia-regalo')).toBe(10_000);
    expect(courtesyMs('rompe-escudo')).toBe(10_000);
    expect(courtesyMs('intercambia-otros')).toBe(15_000);
    expect(courtesyMs('poder-decidir')).toBe(15_000);
    expect(courtesyMs('duelo')).toBe(25_000);
    expect(courtesyMs('publico-decide')).toBe(25_000);
    expect(courtesyMs('terremoto')).toBe(25_000);
    expect(Object.keys(COURTESY_MS_BY_ACTION)).toHaveLength(19);
  });

  it('uses a neutral default for custom or unknown actions', () => {
    expect(courtesyMs('custom-action')).toBe(DEFAULT_COURTESY_MS);
    expect(courtesyMs(null)).toBe(DEFAULT_COURTESY_MS);
    expect(courtesyMs(undefined)).toBe(DEFAULT_COURTESY_MS);
    // `vuelve-girar` never reaches the courtesy path; it falls back safely.
    expect(courtesyMs('vuelve-girar')).toBe(DEFAULT_COURTESY_MS);
  });
});

describe('final-stretch warning state', () => {
  it('starts inactive and normalizes partial records', () => {
    const warnings = createFinalStretchWarnings();
    expect(warnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
    expect(finalStretchActive(warnings)).toBe(false);

    expect(normalizeFinalStretchWarnings({ lastTurn: true })).toEqual({
      lastRound: false,
      lastTurn: true,
      lastMinute: false,
    });
    expect(normalizeFinalStretchWarnings(null)).toEqual(createFinalStretchWarnings());
    expect(finalStretchActive(normalizeFinalStretchWarnings({ lastMinute: true }))).toBe(
      true,
    );
  });
});

describe('due final-stretch warnings', () => {
  it('fires the last-round warning at the configured final round', () => {
    const warnings = createFinalStretchWarnings();
    expect(dueFinalStretchWarnings(warnings, context({ round: 2, rounds: 3 }))).toEqual(
      [],
    );
    expect(dueFinalStretchWarnings(warnings, context({ round: 3, rounds: 3 }))).toEqual([
      'lastRound',
    ]);
  });

  it('fires the last-turn warning on the final remaining slot', () => {
    const warnings = createFinalStretchWarnings();
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ round: 1, rounds: 3, confirmedTurns: 7, totalTurns: 9 }),
      ),
    ).toEqual([]);
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ round: 1, rounds: 3, confirmedTurns: 8, totalTurns: 9 }),
      ),
    ).toEqual(['lastTurn']);
  });

  it('fires the last-minute warning only in timed modes', () => {
    const warnings = createFinalStretchWarnings();
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ completionMode: 'rounds', remainingMs: 30_000 }),
      ),
    ).toEqual([]);
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ completionMode: 'time', remainingMs: LAST_MINUTE_MS + 1 }),
      ),
    ).toEqual([]);
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ completionMode: 'time', remainingMs: LAST_MINUTE_MS }),
      ),
    ).toEqual(['lastMinute']);
    expect(
      dueFinalStretchWarnings(
        warnings,
        context({ completionMode: 'first', remainingMs: 1 }),
      ),
    ).toEqual(['lastMinute']);
  });

  it('does not fire a last-minute warning once time is already exhausted', () => {
    expect(
      dueFinalStretchWarnings(
        createFinalStretchWarnings(),
        context({ completionMode: 'time', remainingMs: 0 }),
      ),
    ).toEqual([]);
  });

  it('applies both warning families in combined mode', () => {
    expect(
      dueFinalStretchWarnings(
        createFinalStretchWarnings(),
        context({
          completionMode: 'first',
          round: 1,
          rounds: 1,
          confirmedTurns: 1,
          totalTurns: 2,
          remainingMs: 30_000,
        }),
      ),
    ).toEqual(['lastRound', 'lastTurn', 'lastMinute']);
  });

  it('never repeats a delivered warning', () => {
    const delivered = {
      lastRound: true,
      lastTurn: true,
      lastMinute: true,
    };
    expect(
      dueFinalStretchWarnings(
        delivered,
        context({
          completionMode: 'first',
          round: 1,
          rounds: 1,
          confirmedTurns: 1,
          totalTurns: 2,
          remainingMs: 1,
        }),
      ),
    ).toEqual([]);
  });

  it('ignores round/turn targets in time mode', () => {
    expect(
      dueFinalStretchWarnings(
        createFinalStretchWarnings(),
        context({
          completionMode: 'time',
          round: 3,
          rounds: 3,
          confirmedTurns: 8,
          totalTurns: 9,
        }),
      ),
    ).toEqual([]);
  });
});
