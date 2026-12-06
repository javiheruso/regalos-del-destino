import { describe, expect, it } from 'vitest';
import {
  advancePosition,
  DEFAULT_CONFIG,
  durationMs,
  initialPosition,
  isTimeUp,
  remainingMs,
  roundsExhausted,
  timeExpiryEffect,
  validateConfig,
  type SessionConfig,
} from '../../src/domain/session';

const config = (patch: Partial<SessionConfig> = {}): SessionConfig => ({
  ...DEFAULT_CONFIG,
  ...patch,
});

describe('turn and round math', () => {
  it('advances players and wraps to the next round', () => {
    let position = initialPosition();
    const cfg = config({ players: 4, rounds: 3 });
    for (let i = 0; i < 4; i += 1) position = advancePosition(cfg, position);
    expect(position).toEqual({ player: 1, round: 2, confirmedTurns: 4 });
  });

  it('reaches twelve confirmed turns for 4 players x 3 rounds and no round 4', () => {
    let position = initialPosition();
    const cfg = config({ players: 4, rounds: 3 });
    for (let i = 0; i < 12; i += 1) position = advancePosition(cfg, position);
    expect(position.confirmedTurns).toBe(12);
    expect(roundsExhausted(cfg, position.confirmedTurns)).toBe(true);
    expect(position.round).toBe(4);
    expect(position.player).toBe(1);
  });

  it('keeps the round in range for time-mode games', () => {
    let position = initialPosition();
    const cfg = config({ players: 2, rounds: 2, completionMode: 'time' });
    for (let i = 0; i < 8; i += 1) position = advancePosition(cfg, position);
    expect(position.round).toBe(2);
    expect(roundsExhausted(cfg, position.confirmedTurns)).toBe(false);
  });
});

describe('timer policy', () => {
  it('computes remaining time and clamps to zero', () => {
    const cfg = config({ durationMinutes: 1, completionMode: 'time' });
    expect(durationMs(cfg)).toBe(60000);
    expect(remainingMs(cfg, 15000)).toBe(45000);
    expect(remainingMs(cfg, 999999)).toBe(0);
    expect(isTimeUp(cfg, 60000)).toBe(true);
  });

  it('ignores time in rounds mode', () => {
    const cfg = config({ completionMode: 'rounds', durationMinutes: 1 });
    expect(isTimeUp(cfg, 999999)).toBe(false);
  });

  it('finishes immediately when awaiting a normal spin', () => {
    expect(timeExpiryEffect('awaiting-spin', true)).toBe('finish-now');
  });

  it('defers the end while a turn is in progress', () => {
    expect(timeExpiryEffect('spinning', true)).toBe('pending-end');
    expect(timeExpiryEffect('narrating-main', true)).toBe('pending-end');
    expect(timeExpiryEffect('executing-action', true)).toBe('pending-end');
  });

  it('closes immediately when waiting to spin again', () => {
    expect(timeExpiryEffect('spin-again', true)).toBe('finish-now');
  });
});

describe('configuration validation', () => {
  it('accepts the defaults', () => {
    expect(validateConfig(DEFAULT_CONFIG).valid).toBe(true);
    expect(DEFAULT_CONFIG.voiceVolume).toBe(1);
    expect(DEFAULT_CONFIG.musicVolume).toBe(0.25);
    expect(DEFAULT_CONFIG.sfxVolume).toBe(0.45);
    expect(DEFAULT_CONFIG.phasesEnabled).toBe(true);
    expect(DEFAULT_CONFIG.freezeTurns).toBe(3);
  });

  it('rejects invalid limits', () => {
    expect(validateConfig(config({ players: 1 })).valid).toBe(false);
    expect(validateConfig(config({ rounds: 0 })).valid).toBe(false);
    expect(validateConfig(config({ durationMinutes: 0 })).valid).toBe(false);
    expect(validateConfig(config({ spinDurationMs: -1 })).valid).toBe(false);
    expect(validateConfig(config({ voiceVolume: 2 })).valid).toBe(false);
    expect(validateConfig(config({ musicVolume: -0.1 })).valid).toBe(false);
    expect(validateConfig(config({ sfxVolume: 2 })).valid).toBe(false);
    expect(validateConfig(config({ freezeTurns: 0 })).valid).toBe(false);
    expect(validateConfig(config({ freezeTurns: 1.5 })).valid).toBe(false);
    expect(validateConfig(config({ freezeTurns: 11 })).valid).toBe(false);
  });

  it('accepts the freeze bounds used by the control-panel input', () => {
    expect(validateConfig(config({ freezeTurns: 1 })).valid).toBe(true);
    expect(validateConfig(config({ freezeTurns: 10 })).valid).toBe(true);
  });
});
