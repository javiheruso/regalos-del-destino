import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { AmbientDirector } from '../../src/audio/director';
import type { AudioPresenter } from '../../src/audio/presenter';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { createInitialState } from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';
import {
  OPENING_ATTENTION_DELAY_MS,
  useAudioDriver,
} from '../../src/app/useAudioDriver';
import { useGameTimer } from '../../src/app/useGameTimer';
import { useSettingsPersistence } from '../../src/app/useSettingsPersistence';
import { useSnapshotPersistence } from '../../src/app/useSnapshotPersistence';
import type { GameRepository } from '../../src/persistence/types';
import { createFallbackManifest } from '../../src/resources/manifest';

afterEach(() => {
  vi.useRealTimers();
});

function repositoryDouble(overrides: Partial<GameRepository> = {}): GameRepository {
  const base = {
    loadSettings: vi.fn(async () => null),
    saveSettings: vi.fn(async () => undefined),
    loadActions: vi.fn(async () => null),
    saveActions: vi.fn(async () => undefined),
    putAsset: vi.fn(async () => undefined),
    getAsset: vi.fn(async () => null),
    listAssets: vi.fn(async () => []),
    deleteAsset: vi.fn(async () => undefined),
    loadSnapshot: vi.fn(async () => null),
    saveSnapshot: vi.fn(async () => undefined),
    clearSnapshot: vi.fn(async () => undefined),
    clearAll: vi.fn(async () => undefined),
  };
  return { ...base, ...overrides } as GameRepository;
}

function presenterDouble(): AudioPresenter {
  return { getCursors: () => ({}) } as unknown as AudioPresenter;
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

function runningState(patch: Partial<GameState> = {}): GameState {
  return {
    ...createInitialState(),
    phase: 'executing-action',
    actions: createFactoryActions(),
    ...patch,
  };
}

describe('useSettingsPersistence', () => {
  it('persists a volume change during play after the debounce', async () => {
    vi.useFakeTimers();
    const saveSettings = vi.fn(async () => undefined);
    const repository = repositoryDouble({ saveSettings });
    const onError = vi.fn();
    const { rerender } = renderHook(
      ({ config }: { config: SessionConfig }) =>
        useSettingsPersistence({
          repository,
          config,
          enabled: true,
          onError,
        }),
      { initialProps: { config: DEFAULT_CONFIG } },
    );

    const louder = { ...DEFAULT_CONFIG, voiceVolume: 0.3 };
    rerender({ config: louder });
    expect(saveSettings).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(saveSettings).toHaveBeenCalledWith(louder);
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not persist while persistence is disabled', async () => {
    vi.useFakeTimers();
    const saveSettings = vi.fn(async () => undefined);
    const repository = repositoryDouble({ saveSettings });
    const { rerender } = renderHook(
      ({ config }: { config: SessionConfig }) =>
        useSettingsPersistence({
          repository,
          config,
          enabled: false,
          onError: vi.fn(),
        }),
      { initialProps: { config: DEFAULT_CONFIG } },
    );
    rerender({ config: { ...DEFAULT_CONFIG, sfxVolume: 0.1 } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe('useSnapshotPersistence', () => {
  it('saves a coherent snapshot on a meaningful transition', async () => {
    vi.useFakeTimers();
    const saveSnapshot = vi.fn(async () => undefined);
    const repository = repositoryDouble({ saveSnapshot });
    const state = runningState();
    renderHook(() =>
      useSnapshotPersistence({
        repository,
        presenter: presenterDouble(),
        state,
        enabled: true,
        onError: vi.fn(),
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(saveSnapshot).toHaveBeenCalledTimes(1);
  });

  it('saves a new snapshot when the volume changes during play', async () => {
    vi.useFakeTimers();
    const saveSnapshot = vi.fn(async () => undefined);
    const repository = repositoryDouble({ saveSnapshot });
    const initial = runningState();
    const { rerender } = renderHook(
      ({ state }: { state: GameState }) =>
        useSnapshotPersistence({
          repository,
          presenter: presenterDouble(),
          state,
          enabled: true,
          onError: vi.fn(),
        }),
      { initialProps: { state: initial } },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    saveSnapshot.mockClear();

    rerender({
      state: {
        ...initial,
        config: { ...initial.config, voiceVolume: 0.2 },
      },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(saveSnapshot).toHaveBeenCalledTimes(1);
  });

  it('surfaces a quota failure through onError without locking', async () => {
    vi.useFakeTimers();
    const quota = new Error('No hay espacio de almacenamiento suficiente.');
    quota.name = 'QuotaExceededError';
    const saveSnapshot = vi.fn(async () => {
      throw quota;
    });
    const repository = repositoryDouble({ saveSnapshot });
    const onError = vi.fn();
    renderHook(() =>
      useSnapshotPersistence({
        repository,
        presenter: presenterDouble(),
        state: runningState(),
        enabled: true,
        onError,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(onError).toHaveBeenCalledWith(quota);
  });

  it('clears the snapshot from the welcome screen', async () => {
    vi.useFakeTimers();
    const clearSnapshot = vi.fn(async () => undefined);
    const repository = repositoryDouble({ clearSnapshot });
    renderHook(() =>
      useSnapshotPersistence({
        repository,
        presenter: presenterDouble(),
        state: createInitialState(),
        enabled: true,
        onError: vi.fn(),
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(clearSnapshot).toHaveBeenCalledTimes(1);
  });
});

describe('useGameTimer', () => {
  it('does not tick while a recovery offer keeps the game disabled', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    renderHook(() =>
      useGameTimer(runningState(), dispatch, false),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ticks with real elapsed deltas when enabled', async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(event: GameEvent) => void>();
    renderHook(() => useGameTimer(runningState(), dispatch, true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(dispatch).toHaveBeenCalled();
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({ type: 'TICK' });
  });
});

function audioPresenterDouble(): AudioPresenter {
  return {
    updateMedia: vi.fn(),
    updateConfig: vi.fn(),
    pause: vi.fn(),
    cancelTurn: vi.fn(),
    resetCursors: vi.fn(),
    beginTurn: vi.fn(() => 1),
    playIntro: vi.fn(async () => 'missing' as const),
    playSpinComment: vi.fn(),
    playMain: vi.fn(async () => 'missing' as const),
    getActiveRunId: vi.fn(() => 1),
    scheduleWaiting: vi.fn(async () => undefined),
    playFinal: vi.fn(async () => 'missing' as const),
    playPhaseOpening: vi.fn(async () => 'missing' as const),
    playEventWarning: vi.fn(async () => 'missing' as const),
  } as unknown as AudioPresenter;
}

function spinningState(): GameState {
  return {
    ...runningState(),
    phase: 'spinning',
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
  };
}

describe('useAudioDriver reduced motion', () => {
  it('ends the spin immediately when reduced motion is requested', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = audioPresenterDouble();
    const state = spinningState();
    renderHook(() =>
      useAudioDriver({
        presenter,
        director: directorDouble(),
        state,
        dispatch,
        manifest: createFallbackManifest(),
        baseUrl: '/',
        assetUrls: {},
        enabled: true,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    vi.unstubAllGlobals();
  });

  it('waits the configured spin duration when motion is allowed', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = audioPresenterDouble();
    const state = spinningState();
    renderHook(() =>
      useAudioDriver({
        presenter,
        director: directorDouble(),
        state,
        dispatch,
        manifest: createFallbackManifest(),
        baseUrl: '/',
        assetUrls: {},
        enabled: true,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'SPIN_ANIMATION_ENDED' }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'SPIN_ANIMATION_ENDED',
      turnToken: state.turnToken,
    });
    vi.unstubAllGlobals();
  });
});

describe('useAudioDriver blocked-primary continuity', () => {
  function driverPresenter(
    overrides: Record<string, unknown>,
  ): AudioPresenter {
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
      playPhaseOpening: vi.fn(async () => 'missing' as const),
      playEventWarning: vi.fn(async () => 'missing' as const),
      ...overrides,
    } as unknown as AudioPresenter;
  }

  it('announces a blocked intro and still completes it', async () => {
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = driverPresenter({
      playIntro: vi.fn(async () => 'blocked' as const),
    });
    const state: GameState = {
      ...createInitialState(),
      phase: 'intro',
      turnToken: 1,
    };
    renderHook(() =>
      useAudioDriver({
        presenter,
        director: directorDouble(),
        state,
        dispatch,
        manifest: createFallbackManifest(),
        baseUrl: '/',
        assetUrls: {},
        enabled: true,
      }),
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'AUDIO_BLOCKED' }),
    );
    expect(dispatch).toHaveBeenCalledWith({ type: 'INTRO_COMPLETE' });
  });

  it('announces a blocked main narration and still ends it', async () => {
    const dispatch = vi.fn<(event: GameEvent) => void>();
    const presenter = driverPresenter({
      playMain: vi.fn(async () => 'blocked' as const),
    });
    const state: GameState = {
      ...createInitialState(),
      phase: 'narrating-main',
      turnToken: 3,
      actions: createFactoryActions(),
      result: {
        actionId: 'cambia-regalo',
        actionName: 'Cambia tu regalo',
        actionType: 'normal',
        actionEffect: 'none',
        image: null,
        audio: null,
        specific: [],
        turnToken: 3,
      },
    };
    renderHook(() =>
      useAudioDriver({
        presenter,
        director: directorDouble(),
        state,
        dispatch,
        manifest: createFallbackManifest(),
        baseUrl: '/',
        assetUrls: {},
        enabled: true,
      }),
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'AUDIO_BLOCKED' }),
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: 'MAIN_NARRATION_ENDED',
      turnToken: 3,
    });
  });
});

describe('useAudioDriver ambient scenes and effects', () => {
  function directed() {
    const setScene = vi.fn();
    const setPaused = vi.fn();
    const playSfx = vi.fn();
    const stopAll = vi.fn();
    const director = {
      updateMedia: vi.fn(),
      updateConfig: vi.fn(),
      setScene,
      setMusicSilenced: vi.fn(),
      setPaused,
      setDucked: vi.fn(),
      stopAll,
      playSfx,
      unlock: vi.fn(),
    } as unknown as AmbientDirector;
    return { director, setScene, setPaused, playSfx, stopAll };
  }

  function result(actionId = 'cambia-regalo') {
    return {
      actionId,
      actionName: 'Acción',
      actionType: 'normal' as const,
      actionEffect: 'none' as const,
      image: null,
      audio: null,
      specific: [],
      turnToken: 1,
    };
  }

  it('maps welcome, game and finish phases to ambient scenes', () => {
    const { director, setScene } = directed();
    const { rerender } = renderHook(
      ({ state }: { state: GameState }) =>
        useAudioDriver({
          presenter: audioPresenterDouble(),
          director,
          state,
          dispatch: vi.fn(),
          manifest: createFallbackManifest(),
          baseUrl: '/',
          assetUrls: {},
          enabled: true,
        }),
      { initialProps: { state: createInitialState() } },
    );

    expect(setScene).toHaveBeenCalledWith('welcome');

    rerender({ state: { ...createInitialState(), phase: 'intro' } });
    expect(setScene).toHaveBeenLastCalledWith('game');

    rerender({ state: runningState() });
    expect(setScene).toHaveBeenLastCalledWith('game');

    rerender({
      state: { ...createInitialState(), phase: 'finished' },
    });
    expect(setScene).toHaveBeenLastCalledWith('finish');
  });

  it('pauses ambient audio and stops it while a recovery dialog is open', () => {
    const { director, setPaused, stopAll } = directed();
    const state = { ...runningState(), paused: true };
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useAudioDriver({
          presenter: audioPresenterDouble(),
          director,
          state,
          dispatch: vi.fn(),
          manifest: createFallbackManifest(),
          baseUrl: '/',
          assetUrls: {},
          enabled,
        }),
      { initialProps: { enabled: true } },
    );
    expect(setPaused).toHaveBeenCalledWith(true);

    rerender({ enabled: false });
    expect(stopAll).toHaveBeenCalled();
  });

  it('fires each effect cue once per turn and never replays it on pause', () => {
    const { director, playSfx } = directed();
    const base: GameState = {
      ...createInitialState(),
      phase: 'spinning',
      turnToken: 1,
      result: result('bloquea-regalo'),
    };
    const { rerender } = renderHook(
      ({ state }: { state: GameState }) =>
        useAudioDriver({
          presenter: audioPresenterDouble(),
          director,
          state,
          dispatch: vi.fn(),
          manifest: createFallbackManifest(),
          baseUrl: '/',
          assetUrls: {},
          enabled: true,
        }),
      { initialProps: { state: base } },
    );
    expect(playSfx).toHaveBeenCalledWith('spin', undefined);

    rerender({ state: { ...base, phase: 'narrating-main' } });
    expect(playSfx).toHaveBeenCalledWith('reveal', undefined);

    rerender({ state: { ...base, phase: 'executing-action' } });
    expect(playSfx).toHaveBeenCalledWith('action', 'bloquea-regalo');
    expect(playSfx).toHaveBeenCalledTimes(3);

    rerender({
      state: { ...base, phase: 'executing-action', paused: true },
    });
    rerender({ state: { ...base, phase: 'executing-action' } });
    expect(playSfx).toHaveBeenCalledTimes(3);
  });
});


describe('useAudioDriver collective opening', () => {
  type Outcome = 'started' | 'missing' | 'blocked' | 'error' | 'stopped';

  function openingPresenter(
    playPhaseOpening: () => Promise<Outcome>,
  ): AudioPresenter {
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
      playPhaseOpening,
      playEventWarning: vi.fn(async () => 'missing' as const),
    } as unknown as AudioPresenter;
  }

  function openingState(restored: boolean, paused = false): GameState {
    return {
      ...createInitialState(),
      phase: 'collective-opening',
      segment: 'discovery',
      pendingSegment: 'conquest',
      openingDone: false,
      openingRestored: restored,
      paused,
      turnToken: 7,
    };
  }

  function renderOpening(
    state: GameState,
    presenter: AudioPresenter,
    director = directorDouble(),
    dispatch = vi.fn<(event: GameEvent) => void>(),
  ) {
    const rendered = renderHook(
      ({ next }: { next: GameState }) =>
        useAudioDriver({
          presenter,
          director,
          state: next,
          dispatch,
          manifest: createFallbackManifest(),
          baseUrl: '/',
          assetUrls: {},
          enabled: true,
        }),
      { initialProps: { next: state } },
    );
    return { ...rendered, dispatch, director };
  }

  it('plays the attention cue, waits one second, then the opening narration', async () => {
    vi.useFakeTimers();
    const playPhaseOpening = vi.fn(async () => 'missing' as const);
    const presenter = openingPresenter(playPhaseOpening);
    const playSfx = vi.fn();
    const director = { ...directorDouble(), playSfx } as unknown as AmbientDirector;

    const { dispatch } = renderOpening(openingState(false), presenter, director);

    // The alarm is immediate; the narration waits for the gap.
    expect(playSfx).toHaveBeenCalledWith('opening', undefined);
    expect(playPhaseOpening).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPENING_ATTENTION_DELAY_MS - 1);
    });
    expect(playPhaseOpening).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(playPhaseOpening).toHaveBeenCalledTimes(1);
    expect(playSfx.mock.invocationCallOrder[0]).toBeLessThan(
      playPhaseOpening.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
    );
    // Audio completion never advances the game on its own.
    expect(dispatch).not.toHaveBeenCalledWith({
      type: 'COLLECTIVE_OPENING_ENDED',
    });
    vi.useRealTimers();
  });

  it('keeps the panel after a missing narration instead of auto-confirming', async () => {
    vi.useFakeTimers();
    const playPhaseOpening = vi.fn(async () => 'missing' as const);
    const { dispatch } = renderOpening(
      openingState(false),
      openingPresenter(playPhaseOpening),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPENING_ATTENTION_DELAY_MS);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(playPhaseOpening).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalledWith({
      type: 'COLLECTIVE_OPENING_ENDED',
    });
    vi.useRealTimers();
  });

  it('announces a blocked narration but still waits for explicit confirmation', async () => {
    vi.useFakeTimers();
    const playPhaseOpening = vi.fn(async () => 'blocked' as const);
    const { dispatch } = renderOpening(
      openingState(false),
      openingPresenter(playPhaseOpening),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPENING_ATTENTION_DELAY_MS);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'AUDIO_BLOCKED' }),
    );
    expect(dispatch).not.toHaveBeenCalledWith({
      type: 'COLLECTIVE_OPENING_ENDED',
    });
    vi.useRealTimers();
  });

  it('does not auto-play a restored opening narration or alarm', async () => {
    vi.useFakeTimers();
    const playPhaseOpening = vi.fn(async () => 'missing' as const);
    const playSfx = vi.fn();
    const director = { ...directorDouble(), playSfx } as unknown as AmbientDirector;
    const presenter = openingPresenter(playPhaseOpening);
    renderOpening(openingState(true, true), presenter, director);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPENING_ATTENTION_DELAY_MS * 2);
    });
    expect(playPhaseOpening).not.toHaveBeenCalled();
    expect(playSfx).not.toHaveBeenCalledWith('opening', undefined);
    vi.useRealTimers();
  });

  it('cancels the pending narration when the phase changes before the gap', async () => {
    vi.useFakeTimers();
    const playPhaseOpening = vi.fn(async () => 'missing' as const);
    const presenter = openingPresenter(playPhaseOpening);
    const { rerender } = renderOpening(openingState(false), presenter);

    rerender({ next: { ...openingState(false), phase: 'awaiting-spin' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPENING_ATTENTION_DELAY_MS * 2);
    });
    expect(playPhaseOpening).not.toHaveBeenCalled();
    expect(presenter.cancelTurn).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
