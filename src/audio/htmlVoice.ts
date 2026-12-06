import { SILENT_UNLOCK_SRC } from './silence';
import type { PlayOptions, VoiceOutcome, VoicePort } from './types';

/**
 * HTMLAudioElement-backed voice channel.
 *
 * A single element is reused so the first user gesture unlocks that element for
 * later programmatic playback. It reports `blocked` when the browser refuses
 * autoplay and `error` for missing/undecodable files, so the caller can keep the
 * game moving. `onStarted` fires only when playback actually begins.
 */
export class HtmlAudioVoice implements VoicePort {
  private audio: HTMLAudioElement | null = null;
  private settle: ((outcome: VoiceOutcome) => void) | null = null;
  private volume = 1;
  private unlockToken = 0;
  private unlocked = false;

  private ensure(): HTMLAudioElement {
    if (!this.audio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.volume = this.volume;
      this.audio = audio;
    }
    return this.audio;
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.audio) this.audio.volume = this.volume;
  }

  unlock(): void {
    // Already unlocked, or real audio is in flight: nothing to prime.
    if (this.unlocked || this.settle !== null) return;
    this.unlocked = true;
    const audio = this.ensure();
    const token = (this.unlockToken += 1);
    // Play a silent source at the normal volume from inside the user gesture.
    // This is what grants the element permission for later real narration.
    audio.volume = this.volume;
    audio.src = SILENT_UNLOCK_SRC;
    let attempt: Promise<void> | undefined;
    try {
      attempt = audio.play();
    } catch {
      return;
    }
    const cleanup = () => {
      // A real narration may have taken over the shared element meanwhile.
      if (this.unlockToken !== token) return;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
    if (attempt && typeof attempt.then === 'function') {
      attempt.then(cleanup).catch(cleanup);
    } else {
      cleanup();
    }
  }

  play(src: string, options: PlayOptions = {}): Promise<VoiceOutcome> {
    this.stop();
    const audio = this.ensure();
    audio.muted = false;
    audio.volume = this.volume;
    audio.preload = 'auto';

    return new Promise<VoiceOutcome>((resolve) => {
      let settled = false;
      let started = false;

      const markStarted = () => {
        if (settled || started) return;
        started = true;
        options.onStarted?.();
      };

      const onEnded = () => finish('ended');
      const onError = () => finish('error');
      const onPlaying = () => markStarted();
      const finish = (outcome: VoiceOutcome) => {
        if (settled) return;
        settled = true;
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
        audio.removeEventListener('playing', onPlaying);
        if (this.settle === finish) this.settle = null;
        resolve(outcome);
      };

      this.settle = finish;
      audio.addEventListener('ended', onEnded, { once: true });
      audio.addEventListener('error', onError, { once: true });
      audio.addEventListener('playing', onPlaying, { once: true });
      audio.src = src;

      let attempt: Promise<void>;
      try {
        attempt = audio.play();
      } catch {
        finish('error');
        return;
      }
      if (attempt && typeof attempt.then === 'function') {
        attempt.then(markStarted).catch((error: unknown) => {
          const name =
            error && typeof error === 'object' && 'name' in error
              ? String((error as { name: unknown }).name)
              : '';
          finish(name === 'NotAllowedError' ? 'blocked' : 'error');
        });
      }
    });
  }

  stop(): void {
    const audio = this.audio;
    const settle = this.settle;
    this.settle = null;
    this.unlockToken += 1;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    settle?.('stopped');
  }
}
