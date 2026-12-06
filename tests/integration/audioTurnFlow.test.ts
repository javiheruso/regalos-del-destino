/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AudioPresenter } from '../../src/audio/presenter';
import { createFactoryActions, ORIGINAL_FACTORY_ACTION_IDS, type ActionDefinition } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { createInitialState, gameReducer } from '../../src/engine/reducer';
import type { GameEvent, GameState } from '../../src/engine/types';
import { parseManifest, type MediaManifest } from '../../src/resources/manifest';
import { FakeScheduler, FakeVoice, flush } from '../helpers/audioDoubles';

// The shipped manifest is the contract; these tests drive the real presenter
// against it with audio doubles, so no browser audio policy is involved.
const shipped: MediaManifest = parseManifest(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'media', 'manifest.json'), 'utf8'),
  ),
).manifest;

const legacyActions = () =>
  createFactoryActions().filter((action) =>
    (ORIGINAL_FACTORY_ACTION_IDS as readonly string[]).includes(action.id),
  );

const cambia = createFactoryActions()[0] as ActionDefinition;

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    phasesEnabled: false,
    players: 2,
    rounds: 1,
    specificDelayMs: 0,
    genericDelayMs: 12000,
    spinDurationMs: 5000,
    ...patch,
  };
}

function setup(patch: Partial<SessionConfig> = {}) {
  const voice = new FakeVoice();
  const scheduler = new FakeScheduler();
  const session = config(patch);
  const presenter = new AudioPresenter({
    voice,
    scheduler,
    manifest: shipped,
    baseUrl: '/',
    config: session,
  });
  let state: GameState = createInitialState();
  const dispatch = (event: GameEvent): GameState => {
    state = gameReducer(state, event);
    return state;
  };
  return {
    voice,
    scheduler,
    presenter,
    dispatch,
    getState: () => state,
    session,
  };
}

describe('shipped narration turn flow', () => {
  it('plays spin → main → specific → wait, then cancels on the next player', async () => {
    const { voice, scheduler, presenter, dispatch, getState, session } = setup();

    dispatch({ type: 'START_GAME', config: session, actions: legacyActions() });
    dispatch({ type: 'INTRO_COMPLETE' });

    // Spin: the first shipped spin comment starts with the animation.
    dispatch({ type: 'SPIN_REQUESTED', random: 0 });
    const spinToken = getState().turnToken;
    expect(getState().result?.actionId).toBe('cambia-regalo');
    const spinRun = presenter.beginTurn(spinToken);
    presenter.playSpinComment(spinRun);
    expect(voice.lastCall()).toBe('/media/audio/spin/01.mp3');

    // Main narration preempts the still-active spin comment.
    dispatch({ type: 'SPIN_ANIMATION_ENDED', turnToken: spinToken });
    expect(getState().phase).toBe('narrating-main');
    const mainRun = presenter.beginTurn(spinToken);
    const main = presenter.playMain(mainRun, cambia);
    expect(voice.lastCall()).toBe('/media/audio/actions/cambia-regalo.mp3');
    voice.resolveLast('ended');
    await expect(main).resolves.toBe('ended');
    dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken: spinToken });
    expect(getState().phase).toBe('executing-action');

    // Specific comment first, then the sequential generic wait list.
    await presenter.scheduleWaiting(mainRun, cambia);
    expect(scheduler.pendingDelays()).toEqual([0]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/media/audio/specific/cambia-regalo/01.mp3');
    voice.resolveLast('ended');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/media/audio/wait/01.mp3');
    voice.resolveLast('ended');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);

    // A volume change during play reaches the single voice channel.
    presenter.updateConfig(config({ voiceVolume: 0.25 }));
    expect(voice.volume).toBe(0.25);

    // Next player cancels the pending generic comment and keeps counters exact.
    presenter.cancelTurn();
    expect(scheduler.size).toBe(0);
    dispatch({ type: 'ADVANCE_TURN' });
    expect(getState().phase).toBe('awaiting-spin');
    expect(getState().player).toBe(2);
    expect(getState().confirmedTurns).toBe(1);
    expect(scheduler.size).toBe(0);
    expect(scheduler.runNext()).toBe(false);
  });

  it('ignores a late callback from a previous turn', async () => {
    const { voice, scheduler, presenter } = setup();
    const staleRun = presenter.beginTurn(1);
    presenter.beginTurn(2);

    await presenter.scheduleWaiting(staleRun, cambia);
    expect(scheduler.size).toBe(0);
    await expect(presenter.playMain(staleRun, cambia)).resolves.toBe('stopped');
    expect(voice.calls).toHaveLength(0);
  });

  it('reaches finished and plays the final narration for the closing turn', async () => {
    const { voice, presenter, dispatch, getState, session } = setup();
    dispatch({ type: 'START_GAME', config: session, actions: legacyActions() });
    dispatch({ type: 'INTRO_COMPLETE' });

    for (let turn = 1; turn <= 2; turn += 1) {
      dispatch({ type: 'SPIN_REQUESTED', random: 0 });
      const token = getState().turnToken;
      dispatch({ type: 'SPIN_ANIMATION_ENDED', turnToken: token });
      const run = presenter.beginTurn(token);
      const main = presenter.playMain(run, cambia);
      voice.resolveLast('ended');
      await main;
      dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken: token });
      dispatch({ type: 'ADVANCE_TURN', automatic: true });
    }

    expect(getState().phase).toBe('finished');
    expect(getState().confirmedTurns).toBe(2);

    const finalRun = presenter.beginTurn(getState().turnToken);
    const final = presenter.playFinal(finalRun);
    expect(voice.lastCall()).toBe('/media/audio/final.mp3');
    voice.resolveLast('ended');
    await expect(final).resolves.toBe('ended');
  });

  it('keeps ascending spin cursors over the 40 shipped comments', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    voice.startLast();
    presenter.playSpinComment(run);
    voice.startLast();
    presenter.playSpinComment(run);
    expect(voice.calls).toEqual([
      '/media/audio/spin/01.mp3',
      '/media/audio/spin/02.mp3',
      '/media/audio/spin/03.mp3',
    ]);
  });
});
