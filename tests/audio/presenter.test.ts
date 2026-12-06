import { describe, expect, it } from 'vitest';
import type { ActionDefinition } from '../../src/domain/actions';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { AudioPresenter } from '../../src/audio/presenter';
import type {
  PlayOptions,
  Scheduler,
  VoiceOutcome,
  VoicePort,
} from '../../src/audio/types';
import type { MediaManifest } from '../../src/resources/manifest';

interface PendingPlay {
  src: string;
  resolve: (outcome: VoiceOutcome) => void;
  settled: boolean;
  started: boolean;
  onStarted?: () => void;
}

class FakeVoice implements VoicePort {
  calls: string[] = [];
  volume = 1;
  stopCount = 0;
  unlockCount = 0;
  pending: PendingPlay[] = [];

  play(src: string, options: PlayOptions = {}): Promise<VoiceOutcome> {
    this.calls.push(src);
    return new Promise<VoiceOutcome>((resolve) => {
      this.pending.push({
        src,
        resolve,
        settled: false,
        started: false,
        onStarted: options.onStarted,
      });
    });
  }

  stop(): void {
    this.stopCount += 1;
    for (const play of this.pending) {
      if (!play.settled) {
        play.settled = true;
        play.resolve('stopped');
      }
    }
  }

  unlock(): void {
    this.unlockCount += 1;
  }

  setVolume(volume: number): void {
    this.volume = volume;
  }

  startLast(): boolean {
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      const play = this.pending[index];
      if (play && !play.settled && !play.started) {
        play.started = true;
        play.onStarted?.();
        return true;
      }
    }
    return false;
  }

  resolveLast(outcome: VoiceOutcome = 'ended'): void {
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      const play = this.pending[index];
      if (play && !play.settled) {
        if (outcome === 'ended' && !play.started) {
          play.started = true;
          play.onStarted?.();
        }
        play.settled = true;
        play.resolve(outcome);
        return;
      }
    }
  }

  lastCall(): string | null {
    return this.calls.at(-1) ?? null;
  }
}

class FakeScheduler implements Scheduler {
  private tasks = new Map<number, { fn: () => void; ms: number }>();
  private nextId = 1;

  setTimeout(fn: () => void, ms: number): number {
    const id = this.nextId;
    this.nextId += 1;
    this.tasks.set(id, { fn, ms });
    return id;
  }

  clearTimeout(id: number): void {
    this.tasks.delete(id);
  }

  pendingDelays(): number[] {
    return [...this.tasks.values()].map((task) => task.ms);
  }

  get size(): number {
    return this.tasks.size;
  }

  runNext(): boolean {
    const first = this.tasks.entries().next();
    if (first.done) return false;
    const [id, task] = first.value;
    this.tasks.delete(id);
    task.fn();
    return true;
  }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return { ...DEFAULT_CONFIG, ...patch };
}

function makeManifest(overrides: Partial<MediaManifest> = {}): MediaManifest {
  const actions = createFactoryActions().map((action) => ({
    id: action.id,
    name: action.name,
    type: action.type,
    order: action.order,
    image: `images/actions/${action.id}.webp`,
    audio:
      action.id === 'cambia-regalo'
        ? 'audio/actions/cambia-regalo.mp3'
        : null,
    specific:
      action.id === 'cambia-regalo'
        ? ['audio/specific/cambia-regalo/01.mp3']
        : [],
  }));
  return {
    version: 1,
    actions,
    ui: { logo: null, welcome: null, stage: null, finish: null },
    music: { welcome: null, background: null, finish: null },
    events: { lastRound: null, lastTurn: null, lastMinute: null },
    finalStretch: [],
    intro: 'audio/intro.mp3',
    final: 'audio/final.mp3',
    spin: ['audio/spin/01.mp3', 'audio/spin/02.mp3', 'audio/spin/03.mp3'],
    wait: ['audio/wait/01.mp3', 'audio/wait/02.mp3'],
    sfx: { spin: null, reveal: null, actions: {} },
    ...overrides,
  };
}

const cambia = createFactoryActions().find(
  (action) => action.id === 'cambia-regalo',
) as ActionDefinition;

function setup(overrides: {
  manifest?: Partial<MediaManifest>;
  config?: Partial<SessionConfig>;
} = {}) {
  const voice = new FakeVoice();
  const scheduler = new FakeScheduler();
  const presenter = new AudioPresenter({
    voice,
    scheduler,
    manifest: makeManifest(overrides.manifest),
    baseUrl: '/app/',
    config: config(overrides.config),
  });
  return { voice, scheduler, presenter };
}

describe('primary narration', () => {
  it('resolves the action audio against the base URL', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    const promise = presenter.playMain(run, cambia);
    expect(voice.lastCall()).toBe('/app/media/audio/actions/cambia-regalo.mp3');
    voice.resolveLast('ended');
    await expect(promise).resolves.toBe('ended');
  });

  it('continues with missing audio instead of blocking', async () => {
    const { voice, presenter } = setup({
      manifest: {
        actions: createFactoryActions().map((action) => ({
          id: action.id,
          name: action.name,
          type: action.type,
          order: action.order,
          image: null,
          audio: null,
          specific: [],
        })),
      },
    });
    const run = presenter.beginTurn(1);
    await expect(presenter.playMain(run, cambia)).resolves.toBe('missing');
    expect(voice.calls).toHaveLength(0);
  });

  it('returns missing for absent intro and final', async () => {
    const { presenter } = setup({ manifest: { intro: null, final: null } });
    const run = presenter.beginTurn(1);
    await expect(presenter.playIntro(run)).resolves.toBe('missing');
    await expect(presenter.playFinal(run)).resolves.toBe('missing');
  });

  it('plays intro and final when refs exist', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    const intro = presenter.playIntro(run);
    expect(voice.lastCall()).toBe('/app/media/audio/intro.mp3');
    voice.resolveLast('ended');
    await intro;
    const final = presenter.playFinal(run);
    expect(voice.lastCall()).toBe('/app/media/audio/final.mp3');
    voice.resolveLast('ended');
    await final;
  });

  it('plays the collective opening as a primary narration', async () => {
    const { voice, presenter } = setup({
      manifest: { phases: { opening: 'audio/events/apertura-colectiva.mp3' } },
    });
    const run = presenter.beginTurn(1);
    const opening = presenter.playPhaseOpening(run);
    expect(voice.lastCall()).toBe(
      '/app/media/audio/events/apertura-colectiva.mp3',
    );
    voice.resolveLast('ended');
    await expect(opening).resolves.toBe('ended');
  });

  it('reports a missing opening narration without blocking', async () => {
    const { voice, presenter } = setup({ manifest: { phases: undefined } });
    const run = presenter.beginTurn(1);
    await expect(presenter.playPhaseOpening(run)).resolves.toBe('missing');
    expect(voice.calls).toHaveLength(0);
  });

  it('preempts the spin comment when the main narration starts', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    expect(voice.lastCall()).toBe('/app/media/audio/spin/01.mp3');
    const main = presenter.playMain(run, cambia);
    expect(voice.lastCall()).toBe('/app/media/audio/actions/cambia-regalo.mp3');
    voice.resolveLast('ended');
    await main;
  });

  it('reactivates audio explicitly after an autoplay block', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    const blocked = presenter.playMain(run, cambia);
    voice.resolveLast('blocked');
    await expect(blocked).resolves.toBe('blocked');
    expect(presenter.isBlocked()).toBe(true);

    const retry = presenter.reactivate();
    expect(voice.lastCall()).toBe('/app/media/audio/actions/cambia-regalo.mp3');
    voice.resolveLast('ended');
    await expect(retry).resolves.toBe('ended');
    expect(presenter.isBlocked()).toBe(false);
  });

  it('stays blocked when the reactivation attempt is blocked again', async () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    const blocked = presenter.playMain(run, cambia);
    voice.resolveLast('blocked');
    await blocked;

    const retry = presenter.reactivate();
    voice.resolveLast('blocked');
    await expect(retry).resolves.toBe('blocked');
    expect(presenter.isBlocked()).toBe(true);
  });

  it('reports presenter activity so ambient audio can duck and recover', async () => {
    const voice = new FakeVoice();
    const events: boolean[] = [];
    const presenter = new AudioPresenter({
      voice,
      scheduler: new FakeScheduler(),
      manifest: makeManifest(),
      baseUrl: '/app/',
      config: config(),
      onVoiceActivity: (active) => events.push(active),
    });

    const run = presenter.beginTurn(1);
    const main = presenter.playMain(run, cambia);
    expect(events).toEqual([true]);
    voice.resolveLast('ended');
    await main;
    expect(events).toEqual([true, false]);
  });

  it('releases ducking when a comment is cancelled', () => {
    const voice = new FakeVoice();
    const events: boolean[] = [];
    const presenter = new AudioPresenter({
      voice,
      scheduler: new FakeScheduler(),
      manifest: makeManifest(),
      baseUrl: '/app/',
      config: config(),
      onVoiceActivity: (active) => events.push(active),
    });

    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    expect(events).toEqual([true]);
    presenter.cancelTurn();
    expect(events).toEqual([true, false]);
  });
});

describe('sequential spin comments', () => {
  it('cycles every spin comment before repeating', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    for (let index = 0; index < 4; index += 1) {
      presenter.playSpinComment(run);
      voice.resolveLast('ended');
    }
    expect(voice.calls).toEqual([
      '/app/media/audio/spin/01.mp3',
      '/app/media/audio/spin/02.mp3',
      '/app/media/audio/spin/03.mp3',
      '/app/media/audio/spin/01.mp3',
    ]);
  });

  it('honours a restored cursor', () => {
    const { voice, presenter } = setup();
    presenter.setCursors({ spin: 2 });
    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    expect(voice.lastCall()).toBe('/app/media/audio/spin/03.mp3');
  });

  it('does nothing when spin comments are disabled or empty', () => {
    const { voice, presenter } = setup({
      config: { comments: { spin: false, specific: true, generic: true } },
    });
    presenter.playSpinComment(presenter.beginTurn(1));
    expect(voice.calls).toHaveLength(0);

    const empty = setup({ manifest: { spin: [] } });
    empty.presenter.playSpinComment(empty.presenter.beginTurn(1));
    expect(empty.voice.calls).toHaveLength(0);
  });
});

describe('waiting comments', () => {
  it('plays the specific comment first, then sequential generic comments', async () => {
    const { voice, scheduler, presenter } = setup({ config: { specificDelayMs: 0 } });
    const run = presenter.beginTurn(1);
    await presenter.scheduleWaiting(run, cambia);
    expect(scheduler.pendingDelays()).toEqual([0]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/specific/cambia-regalo/01.mp3');

    voice.resolveLast('ended');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');

    voice.resolveLast('ended');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/02.mp3');
  });

  it('starts generic comments from the main end when specific is disabled', async () => {
    const { voice, scheduler, presenter } = setup({
      config: { comments: { spin: true, specific: false, generic: true } },
    });
    const run = presenter.beginTurn(1);
    await presenter.scheduleWaiting(run, cambia);
    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
  });

  it('schedules no periodic generic comments for repeat or lose actions', async () => {
    const { voice, scheduler, presenter } = setup({ config: { specificDelayMs: 0 } });
    const repeatLike = { ...cambia, type: 'repeat' as const };
    const run = presenter.beginTurn(1);
    await presenter.scheduleWaiting(run, repeatLike);
    scheduler.runNext();
    voice.resolveLast('ended');
    await flush();
    expect(scheduler.size).toBe(0);
  });

  it('keeps scheduling after audio errors without locking', async () => {
    const { voice, scheduler, presenter } = setup({ config: { specificDelayMs: 0 } });
    const run = presenter.beginTurn(1);
    await presenter.scheduleWaiting(run, cambia);
    scheduler.runNext();
    voice.resolveLast('error');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);
    scheduler.runNext();
    voice.resolveLast('blocked');
    await flush();
    expect(scheduler.pendingDelays()).toEqual([12000]);
  });

  it('does nothing when the generic list is empty', async () => {
    const { scheduler, presenter } = setup({
      manifest: { wait: [], spin: [] },
      config: { comments: { spin: true, specific: false, generic: true } },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia);
    expect(scheduler.size).toBe(0);
  });
});

describe('cancellation and resume', () => {
  it('cancels scheduled comments so late callbacks never fire', async () => {
    const { voice, scheduler, presenter } = setup({ config: { specificDelayMs: 0 } });
    const run = presenter.beginTurn(1);
    await presenter.scheduleWaiting(run, cambia);
    expect(scheduler.size).toBe(1);
    presenter.cancelTurn();
    expect(scheduler.size).toBe(0);
    expect(scheduler.runNext()).toBe(false);
    expect(voice.calls).toHaveLength(0);
  });

  it('stops in-flight audio and invalidates stale runs', async () => {
    const { voice, presenter } = setup();
    const staleRun = presenter.beginTurn(1);
    const pending = presenter.playMain(staleRun, cambia);
    presenter.beginTurn(2);
    await expect(pending).resolves.toBe('stopped');

    await expect(presenter.playMain(staleRun, cambia)).resolves.toBe('stopped');
    expect(voice.calls).toHaveLength(1);
  });

  it('re-arms waiting comments after a resume', async () => {
    const { scheduler, presenter } = setup({ config: { specificDelayMs: 0 } });
    presenter.pause();
    presenter.resumeWaiting(1, cambia);
    expect(scheduler.pendingDelays()).toEqual([0]);
  });

  it('applies volume updates to the voice channel', () => {
    const { voice, presenter } = setup();
    presenter.updateConfig(config({ voiceVolume: 0.25 }));
    expect(voice.volume).toBe(0.25);
  });
});

describe('start-confirmed comment cursors', () => {
  it('does not advance the spin cursor when playback is blocked', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);

    presenter.playSpinComment(run);
    voice.resolveLast('blocked');
    expect(presenter.getCursors().spin).toBeUndefined();
    expect(presenter.isBlocked()).toBe(false);

    presenter.playSpinComment(run);
    expect(voice.calls).toEqual([
      '/app/media/audio/spin/01.mp3',
      '/app/media/audio/spin/01.mp3',
    ]);
  });

  it('does not advance the spin cursor when playback errors', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);

    presenter.playSpinComment(run);
    voice.resolveLast('error');
    expect(presenter.getCursors().spin).toBeUndefined();

    presenter.playSpinComment(run);
    expect(voice.lastCall()).toBe('/app/media/audio/spin/01.mp3');
  });

  it('advances the spin cursor only after a confirmed start', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);

    presenter.playSpinComment(run);
    expect(presenter.getCursors().spin).toBeUndefined();

    voice.startLast();
    expect(presenter.getCursors().spin).toBe(1);

    presenter.playSpinComment(run);
    expect(voice.lastCall()).toBe('/app/media/audio/spin/02.mp3');
  });

  it('does not skip a generic comment that fails before starting', async () => {
    const { voice, scheduler, presenter } = setup({
      config: {
        specificDelayMs: 0,
        comments: { spin: true, specific: false, generic: true },
      },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia);
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');

    voice.resolveLast('blocked');
    await flush();
    // The game keeps scheduling, but the failed comment is retried, not skipped.
    expect(scheduler.pendingDelays()).toEqual([12000]);
    expect(presenter.getCursors().wait).toBeUndefined();

    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/01.mp3');
  });

  it('advances the generic cursor after a confirmed start', async () => {
    const { voice, scheduler, presenter } = setup({
      config: {
        specificDelayMs: 0,
        comments: { spin: true, specific: false, generic: true },
      },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia);
    scheduler.runNext();

    voice.startLast();
    voice.resolveLast('ended');
    await flush();
    scheduler.runNext();
    expect(voice.lastCall()).toBe('/app/media/audio/wait/02.mp3');
  });

  it('retries the same specific comment after a blocked start', async () => {
    const { voice, scheduler, presenter } = setup({
      config: { specificDelayMs: 0 },
    });
    await presenter.scheduleWaiting(presenter.beginTurn(1), cambia);
    scheduler.runNext();
    expect(voice.lastCall()).toBe(
      '/app/media/audio/specific/cambia-regalo/01.mp3',
    );

    voice.resolveLast('blocked');
    await flush();
    expect(presenter.getCursors()['specific:cambia-regalo']).toBeUndefined();
    // Continuity: the generic comment is still scheduled after the failure.
    expect(scheduler.pendingDelays()).toEqual([12000]);
  });

  it('keeps the cursor when a comment is cancelled before it starts', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    presenter.cancelTurn();
    expect(presenter.getCursors().spin).toBeUndefined();

    presenter.playSpinComment(presenter.beginTurn(2));
    expect(voice.lastCall()).toBe('/app/media/audio/spin/01.mp3');
  });

  it('advances past a comment that started before cancellation', () => {
    const { voice, presenter } = setup();
    const run = presenter.beginTurn(1);
    presenter.playSpinComment(run);
    voice.startLast();
    presenter.cancelTurn();

    presenter.playSpinComment(presenter.beginTurn(2));
    expect(voice.lastCall()).toBe('/app/media/audio/spin/02.mp3');
  });

  it('unlocks the voice channel from the explicit start gesture', () => {
    const { voice, presenter } = setup();
    presenter.unlock();
    expect(voice.unlockCount).toBe(1);
  });
});
