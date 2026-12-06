import { describe, expect, it } from 'vitest';
import { AudioPresenter } from '../../src/audio/presenter';
import { createFactoryActions, type ActionDefinition } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import type { MediaManifest } from '../../src/resources/manifest';
import { FakeScheduler, FakeVoice, flush } from '../helpers/audioDoubles';

function manifest(patch: Partial<MediaManifest> = {}): MediaManifest {
  const actions = createFactoryActions().map((action) => ({
    id: action.id,
    name: action.name,
    type: action.type,
    order: action.order,
    image: null,
    audio: action.id === 'cambia-regalo' ? 'audio/actions/cambia-regalo.mp3' : null,
    specific:
      action.id === 'cambia-regalo' ? ['audio/specific/cambia-regalo/01.mp3'] : [],
  }));
  return {
    version: 1,
    actions,
    ui: { logo: null, welcome: null, stage: null, finish: null },
    music: { welcome: null, background: null, finish: null },
    events: {
      lastRound: 'audio/events/ultima-ronda.mp3',
      lastTurn: 'audio/events/ultimo-turno.mp3',
      lastMinute: 'audio/events/ultimo-minuto.mp3',
    },
    finalStretch: ['audio/final-stretch/01.mp3', 'audio/final-stretch/02.mp3'],
    intro: 'audio/intro.mp3',
    final: 'audio/final.mp3',
    spin: ['audio/spin/01.mp3'],
    wait: ['audio/wait/01.mp3', 'audio/wait/02.mp3'],
    sfx: { spin: null, reveal: null, actions: {} },
    ...patch,
  };
}

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return {
    ...DEFAULT_CONFIG,
    comments: { spin: true, specific: false, generic: true },
    specificDelayMs: 0,
    genericDelayMs: 12000,
    ...patch,
  };
}

const cambia = createFactoryActions().find(
  (action) => action.id === 'cambia-regalo',
) as ActionDefinition;

function setup(
  overrides: {
    manifest?: Partial<MediaManifest>;
    config?: Partial<SessionConfig>;
  } = {},
) {
  const voice = new FakeVoice();
  const scheduler = new FakeScheduler();
  const presenter = new AudioPresenter({
    voice,
    scheduler,
    manifest: manifest(overrides.manifest),
    baseUrl: '/app/',
    config: config(overrides.config),
  });
  return { voice, scheduler, presenter };
}

describe('final-stretch event warnings', () => {
  it('plays the declared warning through the single voice channel', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    let started = 0;
    const playback = presenter.playEventWarning(run, manifest().events.lastRound, () => {
      started += 1;
    });
    expect(voice.lastCall()).toBe('/app/media/audio/events/ultima-ronda.mp3');
    voice.startLast();
    expect(started).toBe(1);
    voice.resolveLast('ended');
    await expect(playback).resolves.toBe('ended');
  });

  it('marks a missing warning as handled and stays non-blocking', async () => {
    const { voice, presenter } = setup({
      manifest: {
        events: {
          lastRound: null,
          lastTurn: null,
          lastMinute: null,
        },
      },
    });
    const run = presenter.beginTurn(1);
    let started = 0;
    await expect(
      presenter.playEventWarning(run, null, () => {
        started += 1;
      }),
    ).resolves.toBe('missing');
    expect(voice.calls).toHaveLength(0);
    expect(started).toBe(1);
    expect(presenter.isBlocked()).toBe(false);
  });

  it('does not mark the primary voice as blocked when a warning is blocked', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    const playback = presenter.playEventWarning(run, manifest().events.lastTurn);
    voice.resolveLast('blocked');
    await expect(playback).resolves.toBe('blocked');
    expect(presenter.isBlocked()).toBe(false);
  });
});

describe('generic / final-stretch alternation', () => {
  it('alternates generic and final-stretch sequentially once active', async () => {
    const { voice, scheduler, presenter } = setup();
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
    voice.startLast();
    voice.resolveLast('ended');
    await flush();

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/final-stretch/01.mp3');
    voice.startLast();
    voice.resolveLast('ended');
    await flush();

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/02.mp3');
    voice.startLast();
    expect(presenter.getCursors().wait).toBe(0);
    expect(presenter.getCursors().finalStretch).toBe(1);
    expect(presenter.getCursors().waitAlternation).toBe(1);
  });

  it('keeps using only the generic pool before the final stretch', async () => {
    const { voice, scheduler, presenter } = setup();
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, false);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
    voice.startLast();
    voice.resolveLast('ended');
    await flush();

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/02.mp3');
    expect(presenter.getCursors().finalStretch).toBeUndefined();
    expect(presenter.getCursors().waitAlternation).toBeUndefined();
  });

  it('falls back to the final-stretch pool when the generic list is empty', async () => {
    const { voice, scheduler, presenter } = setup({ manifest: { wait: [] } });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/final-stretch/01.mp3');
  });

  it('falls back to the generic pool when the final-stretch list is empty', async () => {
    const { voice, scheduler, presenter } = setup({
      manifest: { finalStretch: [] },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
  });

  it('honours a restored alternation cursor', async () => {
    const { voice, scheduler, presenter } = setup();
    presenter.setCursors({ waitAlternation: 1 });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/final-stretch/01.mp3');
  });

  it('does not advance the pool when the comment never started', async () => {
    const { voice, scheduler, presenter } = setup();
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
    voice.resolveLast('blocked');
    await flush();
    expect(presenter.getCursors().waitAlternation).toBeUndefined();

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
  });

  it('plays the specific comment first, then starts the alternation', async () => {
    const { voice, scheduler, presenter } = setup({
      config: {
        comments: { spin: true, specific: true, generic: true },
      },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia, true);

    expect(scheduler.pendingDelays()).toEqual([0]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/specific/cambia-regalo/01.mp3');
    voice.startLast();
    voice.resolveLast('ended');
    await flush();

    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
  });

  it('resets the alternation with the other cursors', () => {
    const { presenter } = setup();
    presenter.setCursors({ waitAlternation: 1, finalStretch: 2 });
    presenter.resetCursors();
    expect(presenter.getCursors()).toEqual({});
  });
});
