import type { ActionDefinition } from '../domain/actions';
import {
  commitCursor,
  FINAL_STRETCH_CURSOR_KEY,
  peekCursor,
  resetCursors,
  SPIN_CURSOR_KEY,
  specificCursorKey,
  WAIT_ALTERNATION_CURSOR_KEY,
  WAIT_CURSOR_KEY,
  type CursorMap,
} from '../domain/comments';
import type { SessionConfig } from '../domain/session';
import {
  resolveActionMedia,
  resolveMediaUrl,
  type MediaManifest,
} from '../resources/manifest';
import type { Scheduler, VoiceOutcome, VoicePort } from './types';

export interface AudioPresenterOptions {
  voice: VoicePort;
  scheduler: Scheduler;
  manifest: MediaManifest;
  baseUrl: string;
  assetUrls?: Record<string, string>;
  config: SessionConfig;
  /**
   * Fires when presenter audio starts and stops. Ambient music and effects use
   * it to duck softly and recover afterwards.
   */
  onVoiceActivity?: (active: boolean) => void;
}

/**
 * Orchestrates the single presenter voice.
 *
 * - Main, intro and final are primary and preempt any secondary comment.
 * - Comment lists are sequential per key; cursors persist across rounds.
 * - Every turn gets a run id; stale timers and callbacks are ignored.
 * - Comments never overlap: the next one is scheduled after the previous ends.
 */
export class AudioPresenter {
  private voice: VoicePort;
  private scheduler: Scheduler;
  private manifest: MediaManifest;
  private baseUrl: string;
  private assetUrls: Record<string, string>;
  private config: SessionConfig;
  private onVoiceActivity?: (active: boolean) => void;

  private cursors: CursorMap = resetCursors();
  private activeRunId = 0;
  private timers = new Set<number>();
  private blocked = false;
  private blockedSrc: string | null = null;
  private voiceActivityId = 0;
  private voiceActive = false;

  constructor(options: AudioPresenterOptions) {
    this.voice = options.voice;
    this.scheduler = options.scheduler;
    this.manifest = options.manifest;
    this.baseUrl = options.baseUrl;
    this.assetUrls = options.assetUrls ?? {};
    this.config = options.config;
    this.onVoiceActivity = options.onVoiceActivity;
    this.voice.setVolume(this.config.voiceVolume);
  }

  updateMedia(
    manifest: MediaManifest,
    baseUrl: string,
    assetUrls: Record<string, string> = {},
  ): void {
    this.manifest = manifest;
    this.baseUrl = baseUrl;
    this.assetUrls = assetUrls;
  }

  updateConfig(config: SessionConfig): void {
    this.config = config;
    this.voice.setVolume(config.voiceVolume);
  }

  getCursors(): CursorMap {
    return { ...this.cursors };
  }

  setCursors(cursors: CursorMap): void {
    this.cursors = { ...cursors };
  }

  resetCursors(): void {
    this.cursors = resetCursors();
  }

  getActiveRunId(): number {
    return this.activeRunId;
  }

  /** Starts a new turn run, cancelling the previous one. */
  beginTurn(_turnToken: number): number {
    this.activeRunId += 1;
    this.clearTimers();
    this.endVoice();
    this.voice.stop();
    this.voice.setVolume(this.config.voiceVolume);
    return this.activeRunId;
  }

  /** Cancels audio, timers and invalidates late callbacks. */
  cancelTurn(): void {
    this.activeRunId += 1;
    this.clearTimers();
    this.endVoice();
    this.voice.stop();
  }

  pause(): void {
    this.cancelTurn();
  }

  /**
   * Primes the voice channel during the first explicit user gesture so the
   * browser allows the intro and later narration to start programmatically.
   * It never changes game phase and is safe to call more than once.
   */
  unlock(): void {
    this.voice.unlock();
  }

  private isStale(runId: number): boolean {
    return runId !== this.activeRunId;
  }

  private setVoiceActive(active: boolean): void {
    if (this.voiceActive === active) return;
    this.voiceActive = active;
    this.onVoiceActivity?.(active);
  }

  /**
   * Marks the presenter as speaking and returns an idempotent release callback.
   * A newer play invalidates older callbacks so a stopped comment can never
   * un-duck audio while the main narration is already speaking.
   */
  private beginVoice(): () => void {
    const id = (this.voiceActivityId += 1);
    this.setVoiceActive(true);
    return () => {
      if (id !== this.voiceActivityId) return;
      this.voiceActivityId += 1;
      this.setVoiceActive(false);
    };
  }

  private endVoice(): void {
    this.voiceActivityId += 1;
    this.setVoiceActive(false);
  }

  private clearTimers(): void {
    for (const id of this.timers) {
      this.scheduler.clearTimeout(id);
    }
    this.timers.clear();
  }

  private scheduleTimer(runId: number, ms: number, callback: () => void): void {
    const id = this.scheduler.setTimeout(() => {
      this.timers.delete(id);
      if (this.isStale(runId)) return;
      callback();
    }, ms);
    this.timers.add(id);
  }

  /**
   * Peeks the next comment without moving its cursor. The cursor is committed
   * only in `onStarted`, so blocked/failed/aborted plays never skip an item.
   */
  private peek(
    key: string,
    refs: readonly string[],
  ): { index: number; src: string | null; length: number } {
    const { index, ref } = peekCursor(this.cursors, key, refs);
    return {
      index,
      src: resolveMediaUrl(this.baseUrl, ref, this.assetUrls),
      length: refs.length,
    };
  }

  private commitStarted(
    key: string,
    index: number,
    length: number,
  ): void {
    this.cursors = commitCursor(this.cursors, key, index, length);
  }

  /** Plays the next spin comment (if enabled) as a secondary voice. */
  playSpinComment(runId: number): void {
    if (this.isStale(runId) || !this.config.comments.spin) return;
    const { index, src, length } = this.peek(SPIN_CURSOR_KEY, this.manifest.spin);
    if (!src) return;
    const release = this.beginVoice();
    void this.voice
      .play(src, {
        onStarted: () => {
          if (this.isStale(runId)) return;
          this.commitStarted(SPIN_CURSOR_KEY, index, length);
        },
      })
      .then(release, release);
  }

  private async playPrimary(
    runId: number,
    ref: string | null,
  ): Promise<VoiceOutcome> {
    if (this.isStale(runId)) return 'stopped';
    const src = resolveMediaUrl(this.baseUrl, ref, this.assetUrls);
    if (!src) return 'missing';
    const release = this.beginVoice();
    const outcome = await this.voice.play(src);
    release();
    this.blocked = outcome === 'blocked';
    this.blockedSrc = outcome === 'blocked' ? src : null;
    return outcome;
  }

  /** True after the browser refused to autoplay a primary narration. */
  isBlocked(): boolean {
    return this.blocked;
  }

  /**
   * Explicit re-interaction path after an autoplay block. Replaying the blocked
   * primary from a user gesture unlocks the voice channel for later audio. It
   * never changes game phase, so a second block cannot lock the game.
   */
  async reactivate(): Promise<VoiceOutcome> {
    const src = this.blockedSrc;
    if (!src) {
      this.blocked = false;
      return 'missing';
    }
    const release = this.beginVoice();
    const outcome = await this.voice.play(src);
    release();
    this.blocked = outcome === 'blocked';
    if (!this.blocked) this.blockedSrc = null;
    return outcome;
  }

  playIntro(runId: number): Promise<VoiceOutcome> {
    return this.playPrimary(runId, this.manifest.intro);
  }

  playFinal(runId: number): Promise<VoiceOutcome> {
    return this.playPrimary(runId, this.manifest.final);
  }

  /**
   * Primary collective-opening narration. It cancels secondary comments and
   * follows the same blocked/missing/error continuity as intro and main.
   */
  playPhaseOpening(runId: number): Promise<VoiceOutcome> {
    if (this.isStale(runId)) return Promise.resolve('stopped');
    this.voice.stop();
    return this.playPrimary(runId, this.manifest.phases?.opening ?? null);
  }

  /**
   * One-time final-stretch warning. It preempts secondary comments but stays
   * inside the single voice channel, so it can never overlap the main
   * narration. A blocked or failed warning does not mark the voice channel as
   * blocked and is retried at the next safe boundary.
   */
  playEventWarning(
    runId: number,
    ref: string | null,
    onStarted?: () => void,
  ): Promise<VoiceOutcome> {
    if (this.isStale(runId)) return Promise.resolve('stopped');
    this.voice.stop();
    const src = resolveMediaUrl(this.baseUrl, ref, this.assetUrls);
    if (!src) {
      onStarted?.();
      return Promise.resolve('missing');
    }
    const release = this.beginVoice();
    return this.voice.play(src, { onStarted }).then(
      (outcome) => {
        release();
        return outcome;
      },
      () => {
        release();
        return 'error' as VoiceOutcome;
      },
    );
  }

  /** Plays the main narration for an action; preempts the spin comment. */
  playMain(runId: number, action: ActionDefinition): Promise<VoiceOutcome> {
    if (this.isStale(runId)) return Promise.resolve('stopped');
    this.voice.stop();
    const media = resolveActionMedia(action, this.manifest);
    return this.playPrimary(runId, media.audio);
  }

  /**
   * Picks the pool for the next periodic comment. Before the final stretch it
   * is always the generic wait list. Once active, generic and final-stretch
   * alternate sequentially (generic first), each with its own cursor.
   */
  private chooseGenericPool(useFinalStretch: boolean): {
    key: string;
    refs: readonly string[];
  } {
    const finalStretch = this.manifest.finalStretch ?? [];
    const wait = this.manifest.wait;
    if (!useFinalStretch || finalStretch.length === 0) {
      return { key: WAIT_CURSOR_KEY, refs: wait };
    }
    if (wait.length === 0) {
      return { key: FINAL_STRETCH_CURSOR_KEY, refs: finalStretch };
    }
    const parity = this.cursors[WAIT_ALTERNATION_CURSOR_KEY] ?? 0;
    // Even parity plays a generic comment first; odd plays final-stretch.
    return parity % 2 === 0
      ? { key: WAIT_CURSOR_KEY, refs: wait }
      : { key: FINAL_STRETCH_CURSOR_KEY, refs: finalStretch };
  }

  /**
   * Schedules specific + generic waiting comments after the main narration.
   * Specific comes first; generic repeats only for normal actions. From the
   * first final-stretch warning onward, the periodic comment alternates between
   * the generic list and the final-stretch list without adding a second locution
   * per interval.
   */
  scheduleWaiting(
    runId: number,
    action: ActionDefinition,
    finalStretchActive = false,
  ): Promise<void> {
    if (this.isStale(runId)) return Promise.resolve();
    const media = resolveActionMedia(action, this.manifest);
    const finalStretchRefs = this.manifest.finalStretch ?? [];
    const useFinalStretch = finalStretchActive && finalStretchRefs.length > 0;
    const alternatePools = useFinalStretch && this.manifest.wait.length > 0;
    const specificEnabled =
      this.config.comments.specific && media.specific.length > 0;
    const genericEnabled =
      this.config.comments.generic &&
      action.type === 'normal' &&
      (this.manifest.wait.length > 0 || useFinalStretch);

    const playGeneric = () => {
      if (this.isStale(runId)) return;
      const pool = this.chooseGenericPool(useFinalStretch);
      const { index, src, length } = this.peek(pool.key, pool.refs);
      if (!src) return;
      const release = this.beginVoice();
      const parity = this.cursors[WAIT_ALTERNATION_CURSOR_KEY] ?? 0;
      void this.voice
        .play(src, {
          onStarted: () => {
            if (this.isStale(runId)) return;
            this.commitStarted(pool.key, index, length);
            if (alternatePools) {
              this.cursors = {
                ...this.cursors,
                [WAIT_ALTERNATION_CURSOR_KEY]: (parity + 1) % 2,
              };
            }
          },
        })
        .then((outcome) => {
          release();
          if (outcome === 'stopped' || this.isStale(runId)) return;
          scheduleGeneric();
        });
    };

    const scheduleGeneric = () => {
      if (!genericEnabled || this.isStale(runId)) return;
      this.scheduleTimer(runId, this.config.genericDelayMs, playGeneric);
    };

    const playSpecific = () => {
      if (this.isStale(runId)) return;
      const { index, src, length } = this.peek(
        specificCursorKey(action.id),
        media.specific,
      );
      if (!src) {
        scheduleGeneric();
        return;
      }
      const release = this.beginVoice();
      void this.voice
        .play(src, {
          onStarted: () => {
            if (this.isStale(runId)) return;
            this.commitStarted(specificCursorKey(action.id), index, length);
          },
        })
        .then((outcome) => {
          release();
          if (outcome === 'stopped' || this.isStale(runId)) return;
          scheduleGeneric();
        });
    };

    if (specificEnabled) {
      this.scheduleTimer(runId, this.config.specificDelayMs, playSpecific);
    } else if (genericEnabled) {
      this.scheduleTimer(runId, this.config.genericDelayMs, playGeneric);
    }
    return Promise.resolve();
  }

  /** Re-arms waiting comments after a resume without replaying main audio. */
  resumeWaiting(turnToken: number, action: ActionDefinition): void {
    const runId = this.beginTurn(turnToken);
    void this.scheduleWaiting(runId, action);
  }
}
