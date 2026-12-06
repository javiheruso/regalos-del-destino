import { SILENT_UNLOCK_SRC } from './silence';
import {
  effectiveVolume,
  type MusicOutcome,
  type MusicPlayOptions,
  type MusicPort,
} from './types';

const FADE_STEP_MS = 30;
const DUCK_FADE_MS = 180;

interface ActiveFade {
  timer: number;
  resolve: (completed: boolean) => void;
}

function clampVolume(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isAutoplayBlock(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'name' in error &&
    String((error as { name: unknown }).name) === 'NotAllowedError'
  );
}

/**
 * HTMLAudioElement-backed ambient-music channel.
 *
 * A single element is reused so scene changes fade out the previous track and
 * fade in the next one. `duck` lowers the effective volume while the presenter
 * speaks and restores it afterwards without touching the user's setting.
 */
export class HtmlMusicPlayer implements MusicPort {
  private audio: HTMLAudioElement | null = null;
  private baseVolume = 1;
  private ducked = false;
  private currentSrc: string | null = null;
  private operationToken = 0;
  private fadeToken = 0;
  private fade: ActiveFade | null = null;
  private unlocked = false;
  private unlockToken = 0;

  private ensure(): HTMLAudioElement {
    if (!this.audio) {
      const audio = new Audio();
      audio.preload = 'auto';
      this.audio = audio;
    }
    return this.audio;
  }

  private targetVolume(): number {
    return effectiveVolume(this.baseVolume, this.ducked);
  }

  private invalidateFade(): void {
    const fade = this.fade;
    this.fade = null;
    this.fadeToken += 1;
    if (fade) {
      globalThis.clearInterval(fade.timer);
      fade.resolve(false);
    }
  }

  /**
   * Ramps the element volume from its current value to `target()` over `ms`.
   * `target()` is re-read on every step, so a duck change during a scene fade
   * is picked up without fighting the fade.
   */
  private fadeTo(target: () => number, ms: number): Promise<boolean> {
    this.invalidateFade();
    const audio = this.ensure();
    if (ms <= 0) {
      audio.volume = clampVolume(target());
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const token = this.fadeToken;
      const from = audio.volume;
      const steps = Math.max(1, Math.ceil(ms / FADE_STEP_MS));
      let step = 0;
      const timer = globalThis.setInterval(() => {
        if (token !== this.fadeToken) return;
        step += 1;
        const progress = Math.min(1, step / steps);
        audio.volume = clampVolume(from + (target() - from) * progress);
        if (step >= steps) {
          globalThis.clearInterval(timer);
          this.fade = null;
          this.fadeToken += 1;
          resolve(true);
        }
      }, FADE_STEP_MS) as unknown as number;
      this.fade = { timer, resolve };
    });
  }

  private stopElement(audio: HTMLAudioElement): void {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    this.currentSrc = null;
  }

  private async startSource(
    src: string,
    loop: boolean,
    fadeMs: number,
  ): Promise<MusicOutcome> {
    const audio = this.ensure();
    const token = this.operationToken;
    this.currentSrc = src;
    audio.src = src;
    audio.loop = loop;
    audio.preload = 'auto';
    audio.volume = 0;
    try {
      await audio.play();
    } catch (error) {
      this.currentSrc = null;
      return isAutoplayBlock(error) ? 'blocked' : 'error';
    }
    if (token !== this.operationToken) {
      audio.pause();
      return 'stopped';
    }
    void this.fadeTo(() => this.targetVolume(), fadeMs);
    return 'started';
  }

  play(src: string, options: MusicPlayOptions = {}): Promise<MusicOutcome> {
    this.unlockToken += 1;
    const loop = options.loop ?? false;
    const fadeMs = options.fadeMs ?? 0;
    const audio = this.ensure();

    if (this.currentSrc === src) {
      audio.loop = loop;
      if (audio.paused) {
        const token = this.operationToken;
        return audio
          .play()
          .then<MusicOutcome>(() => {
            if (token !== this.operationToken) return 'stopped';
            void this.fadeTo(() => this.targetVolume(), fadeMs);
            return 'started';
          })
          .catch<MusicOutcome>((error: unknown) =>
            isAutoplayBlock(error) ? 'blocked' : 'error',
          );
      }
      return Promise.resolve('started');
    }

    const token = (this.operationToken += 1);
    const finish = async (): Promise<MusicOutcome> => {
      if (token !== this.operationToken) return 'stopped';
      if (this.currentSrc !== null && fadeMs > 0) {
        const completed = await this.fadeTo(() => 0, Math.round(fadeMs / 2));
        if (!completed || token !== this.operationToken) return 'stopped';
      }
      if (token !== this.operationToken) return 'stopped';
      this.stopElement(audio);
      audio.volume = 0;
      return this.startSource(src, loop, fadeMs);
    };
    return finish();
  }

  stop(fadeMs = 0): void {
    this.unlockToken += 1;
    const token = (this.operationToken += 1);
    const audio = this.audio;
    if (!audio) {
      this.currentSrc = null;
      return;
    }
    if (fadeMs > 0 && !audio.paused) {
      void this.fadeTo(() => 0, fadeMs).then((completed) => {
        if (!completed || token !== this.operationToken) return;
        this.stopElement(audio);
      });
      return;
    }
    this.invalidateFade();
    this.stopElement(audio);
  }

  pause(): void {
    this.unlockToken += 1;
    this.operationToken += 1;
    this.invalidateFade();
    this.audio?.pause();
  }

  resume(): void {
    this.unlockToken += 1;
    const audio = this.audio;
    if (!audio || !this.currentSrc || !audio.paused) return;
    const token = this.operationToken;
    void audio
      .play()
      .then(() => {
        if (token !== this.operationToken) return;
        void this.fadeTo(() => this.targetVolume(), DUCK_FADE_MS);
      })
      .catch(() => undefined);
  }

  setVolume(volume: number): void {
    this.baseVolume = clampVolume(volume);
    if (!this.fade && this.audio) {
      this.audio.volume = this.targetVolume();
    }
  }

  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    if (!this.fade && this.audio) {
      void this.fadeTo(() => this.targetVolume(), DUCK_FADE_MS);
    }
  }

  isPlaying(): boolean {
    const audio = this.audio;
    return Boolean(audio && this.currentSrc !== null && !audio.paused && !audio.ended);
  }

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    // Never interrupt a track that is already playing: the first gesture is
    // also the moment welcome music may have just started legally.
    if (this.isPlaying()) return;
    const audio = this.ensure();
    const token = (this.unlockToken += 1);
    audio.loop = false;
    audio.src = SILENT_UNLOCK_SRC;
    audio.volume = this.targetVolume();
    void audio
      .play()
      .then(() => {
        if (token !== this.unlockToken) return;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      })
      .catch(() => undefined);
  }
}
