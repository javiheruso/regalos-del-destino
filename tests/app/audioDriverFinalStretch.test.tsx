import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { AmbientDirector } from '../../src/audio/director';
import type { AudioPresenter } from '../../src/audio/presenter';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { createInitialState } from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';
import { useAudioDriver } from '../../src/app/useAudioDriver';
import { createFallbackManifest, type MediaManifest } from '../../src/resources/manifest';

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    players: 2,
    rounds: 1,
    phasesEnabled: false,
    ...patch,
  };
}

function state(
  patch: Partial<GameState> = {},
  configPatch: Partial<SessionConfig> = {},
): GameState {
  const base = createInitialState(config(configPatch), createFactoryActions());
  return {
    ...base,
    round: 1,
    player: 1,
    confirmedTurns: 0,
    ...patch,
  };
}

function manifest(): MediaManifest {
  return {
    ...createFallbackManifest(),
    events: {
      lastRound: 'audio/events/ultima-ronda.mp3',
      lastTurn: 'audio/events/ultimo-turno.mp3',
      lastMinute: 'audio/events/ultimo-minuto.mp3',
    },
    finalStretch: ['audio/final-stretch/01.mp3'],
  };
}

function directorDouble(): AmbientDirector {
  return {
    updateMedia: vi.fn(),
    updateConfig: vi.fn(),
    setScene: vi.fn(),
    setMusicSilenced: vi.fn(),
    setPaused: vi.fn(),
    setDucked: vi.fn(),
    stopAll: vi.fn(),
    playSfx: vi.fn(),
    unlock: vi.fn(),
  } as unknown as AmbientDirector;
}

function presenterDouble(overrides: Record<string, unknown> = {}): AudioPresenter {
  return {
    updateMedia: vi.fn(),
    updateConfig: vi.fn(),
    pause: vi.fn(),
    cancelTurn: vi.fn(),
    resetCursors: vi.fn(),
    beginTurn: vi.fn(() => 1),
    playSpinComment: vi.fn(),
    getActiveRunId: vi.fn(() => 1),
    scheduleWaiting: vi.fn(async () => undefined),
    playIntro: vi.fn(async () => 'missing' as const),
    playMain: vi.fn(async () => 'missing' as const),
    playFinal: vi.fn(async () => 'missing' as const),
    playPhaseOpening: vi.fn(async () => 'missing' as const),
    playEventWarning: vi.fn(
      async (_runId: number, _ref: string | null, onStarted?: () => void) => {
        onStarted?.();
        return 'ended' as const;
      },
    ),
    ...overrides,
  } as unknown as AudioPresenter;
}

const flushPromises = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

function renderDriver(
  current: GameState,
  presenter: AudioPresenter,
  dispatch: (event: GameEvent) => void = vi.fn(),
  currentManifest: MediaManifest = manifest(),
) {
  return renderHook(() =>
    useAudioDriver({
      presenter,
      director: directorDouble(),
      state: current,
      dispatch,
      manifest: currentManifest,
      baseUrl: '/',
      assetUrls: {},
      enabled: true,
    }),
  );
}

describe('final-stretch warning playback', () => {
  it('plays the last-round warning once at the safe boundary', async () => {
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = presenterDouble();
    renderDriver(state({ phase: 'awaiting-spin' }), presenter, dispatch);

    await act(async () => {
      await flushPromises();
    });

    expect(presenter.playEventWarning).toHaveBeenCalledWith(
      1,
      'audio/events/ultima-ronda.mp3',
      expect.any(Function),
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastRound',
    });
  });

  it('never starts a warning during the main narration', async () => {
    const presenter = presenterDouble();
    renderDriver(
      state({
        phase: 'narrating-main',
        result: {
          actionId: 'cambia-regalo',
          actionName: 'Cambia tu regalo',
          actionType: 'normal',
          actionEffect: 'none',
          image: null,
          audio: null,
          specific: [],
          turnToken: 0,
        },
      }),
      presenter,
    );

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.playEventWarning).not.toHaveBeenCalled();
  });

  it('does not replay an already delivered warning', async () => {
    const presenter = presenterDouble();
    renderDriver(
      state({
        phase: 'awaiting-spin',
        finalStretchWarnings: {
          lastRound: true,
          lastTurn: false,
          lastMinute: false,
        },
      }),
      presenter,
    );

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.playEventWarning).not.toHaveBeenCalled();
  });

  it('chains simultaneous warnings in a fixed order', async () => {
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const refs: (string | null)[] = [];
    const presenter = presenterDouble({
      playEventWarning: vi.fn(
        async (_runId: number, ref: string | null, onStarted?: () => void) => {
          refs.push(ref);
          onStarted?.();
          return 'ended' as const;
        },
      ),
    });
    renderDriver(
      state(
        { phase: 'awaiting-spin' },
        { completionMode: 'first', durationMinutes: 0.5 },
      ),
      presenter,
      dispatch,
    );

    await act(async () => {
      await flushPromises();
      await flushPromises();
    });

    expect(refs).toEqual([
      'audio/events/ultima-ronda.mp3',
      'audio/events/ultimo-minuto.mp3',
    ]);
    expect(dispatch).toHaveBeenCalledWith({
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastRound',
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'FINAL_STRETCH_WARNING_PLAYED',
      warning: 'lastMinute',
    });
  });

  it('does not mark a blocked warning as delivered', async () => {
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = presenterDouble({
      playEventWarning: vi.fn(async () => 'blocked' as const),
    });
    renderDriver(state({ phase: 'awaiting-spin' }), presenter, dispatch);

    await act(async () => {
      await flushPromises();
    });
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'FINAL_STRETCH_WARNING_PLAYED' }),
    );
  });

  it('does not announce warnings while paused', async () => {
    const presenter = presenterDouble();
    renderDriver(state({ phase: 'awaiting-spin', paused: true }), presenter);

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.playEventWarning).not.toHaveBeenCalled();
  });
});

describe('final-stretch comment activation', () => {
  const cambiaResult = {
    actionId: 'cambia-regalo',
    actionName: 'Cambia tu regalo',
    actionType: 'normal' as const,
    actionEffect: 'none' as const,
    image: null,
    audio: null,
    specific: [] as string[],
    turnToken: 0,
  };

  it('skips secondary comments on the final action', async () => {
    const presenter = presenterDouble();
    renderDriver(
      state({
        phase: 'executing-action',
        player: 2,
        confirmedTurns: 1,
        result: cambiaResult,
      }),
      presenter,
    );

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.scheduleWaiting).not.toHaveBeenCalled();
  });

  it('activates the final-stretch pool once a warning was delivered', async () => {
    const presenter = presenterDouble();
    renderDriver(
      state(
        {
          phase: 'executing-action',
          player: 2,
          confirmedTurns: 1,
          result: cambiaResult,
          finalStretchWarnings: {
            lastRound: true,
            lastTurn: false,
            lastMinute: false,
          },
        },
        { rounds: 2 },
      ),
      presenter,
    );

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.scheduleWaiting).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ id: 'cambia-regalo' }),
      true,
    );
  });

  it('keeps the generic pool before the first warning', async () => {
    const presenter = presenterDouble();
    renderDriver(
      state(
        {
          phase: 'executing-action',
          player: 2,
          confirmedTurns: 1,
          result: cambiaResult,
        },
        { rounds: 2 },
      ),
      presenter,
    );

    await act(async () => {
      await flushPromises();
    });
    expect(presenter.scheduleWaiting).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ id: 'cambia-regalo' }),
      false,
    );
  });
});
