import type { SessionConfig } from '../domain/session';
import { resolveMediaUrl, type MediaManifest } from '../resources/manifest';
import type { MusicPort, SfxPort } from './types';

export type AmbientScene = 'welcome' | 'game' | 'finish' | 'silent';
export type SfxCue = 'spin' | 'reveal' | 'opening' | 'action';

export const AMBIENT_FADE_MS = 700;

export interface AmbientDirectorOptions {
  music: MusicPort;
  sfx: SfxPort;
  manifest: MediaManifest;
  baseUrl: string;
  config: SessionConfig;
  assetUrls?: Record<string, string>;
}

/**
 * Owns ambient music and one-shot effects, independently from the presenter
 * voice channel.
 *
 * - One music scene is active at a time; game background loops and never
 *   restarts per turn.
 * - Scene changes fade out the old track and fade in the new one. Pausing
 *   pauses music and stops effects; resuming
 *   continues the same track.
 * - A recoverable game starts paused, so no music autoplays after a reload.
 * - Effects never overlap: the effect channel replaces the previous cue.
 */
export class AmbientDirector {
  private music: MusicPort;
  private sfx: SfxPort;
  private manifest: MediaManifest;
  private baseUrl: string;
  private assetUrls: Record<string, string>;
  private config: SessionConfig;

  private desiredScene: AmbientScene = 'silent';
  private startedScene: AmbientScene | null = null;
  private applyingScene: AmbientScene | null = null;
  private paused = false;
  private musicSilenced = false;
  private applyToken = 0;

  constructor(options: AmbientDirectorOptions) {
    this.music = options.music;
    this.sfx = options.sfx;
    this.manifest = options.manifest;
    this.baseUrl = options.baseUrl;
    this.assetUrls = options.assetUrls ?? {};
    this.config = options.config;
    this.music.setVolume(this.config.musicVolume);
    this.sfx.setVolume(this.config.sfxVolume);
  }

  updateMedia(
    manifest: MediaManifest,
    baseUrl: string,
    assetUrls: Record<string, string> = {},
  ): void {
    this.manifest = manifest;
    this.baseUrl = baseUrl;
    this.assetUrls = assetUrls;
    this.reconcile();
  }

  updateConfig(config: SessionConfig): void {
    this.config = config;
    this.music.setVolume(config.musicVolume);
    this.sfx.setVolume(config.sfxVolume);
  }

  getScene(): AmbientScene {
    return this.desiredScene;
  }

  setScene(scene: AmbientScene): void {
    // Re-evaluate even when the scene did not change if nothing is loaded yet
    // (for example after a recovery dialog released the app).
    if (this.desiredScene === scene && this.startedScene === scene) return;
    this.desiredScene = scene;
    this.reconcile();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.music.pause();
      this.sfx.stop();
      return;
    }
    if (this.musicSilenced) return;
    if (this.startedScene === this.desiredScene) {
      this.music.resume();
      return;
    }
    this.reconcile();
  }

  /**
   * Pauses only the background music for the collective opening, leaving the
   * one-shot effects channel available for the authorized attention cue. The
   * current track resumes (does not restart) when the opening ends.
   */
  setMusicSilenced(silenced: boolean): void {
    if (this.musicSilenced === silenced) return;
    this.musicSilenced = silenced;
    if (silenced) {
      this.music.pause();
      return;
    }
    if (this.paused) return;
    if (this.startedScene === this.desiredScene) {
      this.music.resume();
      return;
    }
    this.reconcile();
  }

  /** Softly lowers music and effects while the presenter speaks. */
  setDucked(ducked: boolean): void {
    this.music.setDucked(ducked);
    this.sfx.setDucked(ducked);
  }

  /**
   * Explicit re-interaction path: primes both media elements and retries the
   * current scene only if it has no track loaded yet. A playing track is never
   * restarted.
   */
  unlock(): void {
    this.music.unlock();
    this.sfx.unlock();
    if (
      !this.paused &&
      (this.startedScene !== this.desiredScene || !this.music.isPlaying())
    ) {
      this.reconcile();
    }
  }

  /** Stops ambient audio (for example while a recovery dialog owns the UI). */
  stopAll(): void {
    this.applyToken += 1;
    this.musicSilenced = false;
    this.music.stop(0);
    this.sfx.stop();
    this.startedScene = null;
    this.applyingScene = null;
  }

  playSfx(cue: SfxCue, actionId?: string): void {
    if (this.paused) return;
    const ref =
      cue === 'spin'
        ? this.manifest.sfx.spin
        : cue === 'reveal'
          ? this.manifest.sfx.reveal
          : cue === 'opening'
            ? (this.manifest.sfx.opening ?? null)
            : actionId
              ? (this.manifest.sfx.actions[actionId] ?? null)
              : null;
    if (!ref) return;
    const src = resolveMediaUrl(this.baseUrl, ref, this.assetUrls);
    if (!src) return;
    void this.sfx.play(src);
  }

  private sceneRef(scene: AmbientScene): string | null {
    switch (scene) {
      case 'welcome':
        return this.manifest.music.welcome;
      case 'game':
        return this.manifest.music.background;
      case 'finish':
        return this.manifest.music.finish;
      case 'silent':
        return null;
      default:
        return null;
    }
  }

  private reconcile(): void {
    if (this.paused || this.musicSilenced) return;
    const scene = this.desiredScene;
    const ref = this.sceneRef(scene);
    if (!ref) {
      if (this.startedScene !== null) {
        this.applyToken += 1;
        this.music.stop(AMBIENT_FADE_MS);
        this.startedScene = null;
      }
      return;
    }
    if (this.startedScene === scene && this.music.isPlaying()) return;
    if (this.applyingScene === scene) return;

    const src = resolveMediaUrl(this.baseUrl, ref, this.assetUrls);
    if (!src) return;
    const token = (this.applyToken += 1);
    this.applyingScene = scene;
    void this.music
      .play(src, { loop: scene === 'game', fadeMs: AMBIENT_FADE_MS })
      .then((outcome) => {
        if (token !== this.applyToken) return;
        this.applyingScene = null;
        this.startedScene = outcome === 'started' ? scene : null;
      });
  }
}
