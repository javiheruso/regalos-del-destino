import type {
  MusicOutcome,
  MusicPlayOptions,
  MusicPort,
  PlayOptions,
  Scheduler,
  SfxOutcome,
  SfxPort,
  VoiceOutcome,
  VoicePort,
} from '../../src/audio/types';

export interface PendingPlay {
  src: string;
  resolve: (outcome: VoiceOutcome) => void;
  settled: boolean;
  started: boolean;
  onStarted?: () => void;
}

export class FakeVoice implements VoicePort {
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

  /** Simulates the browser confirming that the most recent play started. */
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
        // `ended` implies the browser confirmed playback before it finished.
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

export class FakeScheduler implements Scheduler {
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

export const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export interface MusicCall {
  src: string;
  loop: boolean;
  fadeMs: number;
}

export class FakeMusicPort implements MusicPort {
  calls: MusicCall[] = [];
  volume = 1;
  ducked = false;
  stopped = 0;
  paused = false;
  unlocked = 0;
  currentSrc: string | null = null;
  playing = false;

  play(src: string, options: MusicPlayOptions = {}): Promise<MusicOutcome> {
    this.calls.push({
      src,
      loop: options.loop ?? false,
      fadeMs: options.fadeMs ?? 0,
    });
    this.currentSrc = src;
    this.playing = true;
    return Promise.resolve('started');
  }

  stop(): void {
    this.stopped += 1;
    this.currentSrc = null;
    this.playing = false;
  }

  pause(): void {
    this.paused = true;
    this.playing = false;
  }

  resume(): void {
    this.paused = false;
    this.playing = this.currentSrc !== null;
  }

  setVolume(volume: number): void {
    this.volume = volume;
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  unlock(): void {
    this.unlocked += 1;
  }
}

export class FakeSfxPort implements SfxPort {
  calls: string[] = [];
  volume = 1;
  ducked = false;
  stopped = 0;
  unlocked = 0;

  play(src: string): Promise<SfxOutcome> {
    this.calls.push(src);
    return Promise.resolve('started');
  }

  stop(): void {
    this.stopped += 1;
  }

  setVolume(volume: number): void {
    this.volume = volume;
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
  }

  unlock(): void {
    this.unlocked += 1;
  }
}
