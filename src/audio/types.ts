export type VoiceOutcome = 'ended' | 'error' | 'blocked' | 'missing' | 'stopped';

export interface PlayOptions {
  /**
   * Called at most once, only when the browser confirms that playback actually
   * started (the media element began advancing). It is never called when the
   * browser blocks autoplay or the file fails before it starts.
   */
  onStarted?: () => void;
}

/** A single logical voice channel. Implementations must never overlap voices. */
export interface VoicePort {
  play(src: string, options?: PlayOptions): Promise<VoiceOutcome>;
  stop(): void;
  setVolume(volume: number): void;
  /**
   * Marks the shared audio element as user-activated during the first explicit
   * gesture, so later programmatic playback is allowed by the autoplay policy.
   */
  unlock(): void;
}

export type MusicOutcome = 'started' | 'blocked' | 'error' | 'stopped';

export interface MusicPlayOptions {
  loop?: boolean;
  /** Fade-out of the previous track plus fade-in of the new one. */
  fadeMs?: number;
}

/**
 * A single logical ambient-music channel. It fades between scene tracks and
 * exposes a duck switch so the presenter voice always stays on top.
 */
export interface MusicPort {
  play(src: string, options?: MusicPlayOptions): Promise<MusicOutcome>;
  stop(fadeMs?: number): void;
  pause(): void;
  resume(): void;
  setVolume(volume: number): void;
  setDucked(ducked: boolean): void;
  isPlaying(): boolean;
  unlock(): void;
}

export type SfxOutcome = 'started' | 'blocked' | 'error' | 'stopped';

/** One-shot effects channel; a new effect replaces the previous one. */
export interface SfxPort {
  play(src: string): Promise<SfxOutcome>;
  stop(): void;
  setVolume(volume: number): void;
  setDucked(ducked: boolean): void;
  unlock(): void;
}

/** Music and effects drop to this fraction while the presenter speaks. */
export const DUCK_FACTOR = 0.35;

export function effectiveVolume(base: number, ducked: boolean): number {
  const clamped = Math.min(1, Math.max(0, base));
  return clamped * (ducked ? DUCK_FACTOR : 1);
}

export interface Scheduler {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
}
