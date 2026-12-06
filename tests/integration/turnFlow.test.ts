import { describe, expect, it } from 'vitest';
import { AudioPresenter } from '../../src/audio/presenter';
import { createFactoryActions, ORIGINAL_FACTORY_ACTION_IDS } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import {
  createInitialState,
  gameReducer,
  selectControls,
} from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';
import type { MediaManifest } from '../../src/resources/manifest';
import {
  FakeScheduler,
  FakeVoice,
  flush,
} from '../helpers/audioDoubles';

const legacyActions = () =>
  createFactoryActions().filter((action) =>
    (ORIGINAL_FACTORY_ACTION_IDS as readonly string[]).includes(action.id),
  );

function manifest(): MediaManifest {
  return {
    version: 1,
    actions: createFactoryActions().map((action) => ({
      id: action.id,
      name: action.name,
      type: action.type,
      order: action.order,
      image: null,
      audio:
        action.id === 'cambia-regalo'
          ? 'audio/actions/cambia-regalo.mp3'
          : null,
      specific:
        action.id === 'cambia-regalo'
          ? ['audio/specific/cambia-regalo/01.mp3']
          : action.id === 'vuelve-girar'
            ? ['audio/specific/vuelve-girar/01.mp3']
            : [],
    })),
    ui: { logo: null, welcome: null, stage: null, finish: null },
    music: { welcome: null, background: null, finish: null },
    events: { lastRound: null, lastTurn: null, lastMinute: null },
    finalStretch: [],
    intro: null,
    final: null,
    spin: ['audio/spin/01.mp3'],
    wait: ['audio/wait/01.mp3'],
    sfx: { spin: null, reveal: null, actions: {} },
  };
}

function config(): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    phasesEnabled: false,
    players: 2,
    rounds: 1,
    specificDelayMs: 0,
    genericDelayMs: 12000,
    spinDurationMs: 5000,
  };
}

describe('engine + audio integration', () => {
  it('drives a full turn and cancels stale comments on advance', async () => {
    const voice = new FakeVoice();
    const scheduler = new FakeScheduler();
    const presenter = new AudioPresenter({
      voice,
      scheduler,
      manifest: manifest(),
      baseUrl: '/',
      config: config(),
    });

    let state: GameState = createInitialState();
    const dispatch = (event: GameEvent) => {
      state = gameReducer(state, event);
      return state;
    };

    dispatch({ type: 'START_GAME', config: config(), actions: legacyActions() });
    dispatch({ type: 'INTRO_COMPLETE' });

    // Spin: the spin comment starts alongside the animation.
    dispatch({ type: 'SPIN_REQUESTED', random: 0 });
    let run = presenter.beginTurn(state.turnToken);
    presenter.playSpinComment(run);
    expect(voice.lastCall()).toBe('/media/audio/spin/01.mp3');

    // Animation ends: main narration preempts the spin comment.
    dispatch({ type: 'SPIN_ANIMATION_ENDED', turnToken: state.turnToken });
    run = presenter.beginTurn(state.turnToken);
    const action = state.actions.find((a) => a.id === 'cambia-regalo');
    if (!action) throw new Error('missing action');
    const main = presenter.playMain(run, action);
    expect(voice.lastCall()).toBe('/media/audio/actions/cambia-regalo.mp3');
    voice.resolveLast('ended');
    await main;
    dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken: state.turnToken });
    expect(state.phase).toBe('executing-action');
    expect(selectControls(state).canAdvance).toBe(true);

    // Waiting comments: specific first, then generic.
    await presenter.scheduleWaiting(run, action);
    expect(scheduler.pendingDelays()).toEqual([0]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/media/audio/specific/cambia-regalo/01.mp3');
    voice.resolveLast('ended');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);

    // Advance cancels the pending generic comment and confirms one turn.
    presenter.cancelTurn();
    expect(scheduler.size).toBe(0);
    dispatch({ type: 'ADVANCE_TURN' });
    expect(state.phase).toBe('awaiting-spin');
    expect(state.confirmedTurns).toBe(1);
    expect(state.player).toBe(2);
    expect(scheduler.runNext()).toBe(false);
  });

  it('repeat results keep the turn and only schedule the specific comment', async () => {
    const voice = new FakeVoice();
    const scheduler = new FakeScheduler();
    const presenter = new AudioPresenter({
      voice,
      scheduler,
      manifest: manifest(),
      baseUrl: '/',
      config: { ...config(), specificDelayMs: 0 },
    });
    let state: GameState = createInitialState();
    const dispatch = (event: GameEvent) => {
      state = gameReducer(state, event);
      return state;
    };
    dispatch({ type: 'START_GAME', config: config(), actions: legacyActions() });
    dispatch({ type: 'INTRO_COMPLETE' });
    dispatch({ type: 'SPIN_REQUESTED', random: 0.85 });
    expect(state.result?.actionType).toBe('repeat');
    dispatch({ type: 'SPIN_ANIMATION_ENDED', turnToken: state.turnToken });
    const repeat = state.actions.find((a) => a.id === 'vuelve-girar');
    if (!repeat) throw new Error('missing repeat action');
    dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken: state.turnToken });
    expect(state.phase).toBe('spin-again');
    expect(state.confirmedTurns).toBe(0);

    const run = presenter.beginTurn(state.turnToken);
    await presenter.scheduleWaiting(run, repeat);
    expect(scheduler.pendingDelays()).toEqual([0]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/media/audio/specific/vuelve-girar/01.mp3');
    voice.resolveLast('ended');
    await flush();
    expect(scheduler.size).toBe(0);
    expect(state.player).toBe(1);
    expect(state.round).toBe(1);
  });
});
