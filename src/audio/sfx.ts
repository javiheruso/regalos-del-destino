import { SILENT_UNLOCK_SRC } from './silence';
import { effectiveVolume, type SfxOutcome, type SfxPort } from './types';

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
 * One-shot effects channel.
 *
 * Effects never overlap each other: starting a new cue stops the previous one
 * and reuses a single element. Volume follows the user setting multiplied by
 * the presenter duck factor.
 */
export class HtmlSfxPlayer implements SfxPort {
  private audio: HTMLAudioElement | null = null;
  private baseVolume = 1;
  private ducked = false;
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

  play(src: string): Promise<SfxOutcome> {
    this.unlockToken += 1;
    const audio = this.ensure();
    this.stop();
    audio.src = src;
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = this.targetVolume();
    return audio
      .play()
      .then<SfxOutcome>(() => 'started')
      .catch<SfxOutcome>((error: unknown) =>
        isAutoplayBlock(error) ? 'blocked' : 'error',
      );
  }

  stop(): void {
    this.unlockToken += 1;
    const audio = this.audio;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  setVolume(volume: number): void {
    this.baseVolume = clampVolume(volume);
    if (this.audio) this.audio.volume = this.targetVolume();
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    if (this.audio) this.audio.volume = this.targetVolume();
  }

  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    const audio = this.ensure();
    if (!audio.paused && audio.src) return;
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
