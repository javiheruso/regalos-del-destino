/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AMBIENT_FADE_MS, AmbientDirector } from '../../src/audio/director';
import { DUCK_FACTOR, effectiveVolume } from '../../src/audio/types';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';
import { parseManifest, type MediaManifest } from '../../src/resources/manifest';
import { FakeMusicPort, FakeSfxPort, flush } from '../helpers/audioDoubles';

const shipped: MediaManifest = parseManifest(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'media', 'manifest.json'), 'utf8'),
  ),
).manifest;

function setup(patch: Partial<SessionConfig> = {}) {
  const music = new FakeMusicPort();
  const sfx = new FakeSfxPort();
  const config = { ...DEFAULT_CONFIG, ...patch };
  const director = new AmbientDirector({
    music,
    sfx,
    manifest: shipped,
    baseUrl: '/repo/',
    config,
  });
  return { music, sfx, config, director };
}

describe('ambient scene music', () => {
  it('fades between welcome, looping background and finish scenes', async () => {
    const { music, director } = setup();

    director.setScene('welcome');
    await flush();
    expect(music.calls[0]).toEqual({
      src: '/repo/media/music/welcome.mp3',
      loop: false,
      fadeMs: AMBIENT_FADE_MS,
    });

    director.setScene('game');
    await flush();
    expect(music.calls[1]).toEqual({
      src: '/repo/media/music/background.mp3',
      loop: true,
      fadeMs: AMBIENT_FADE_MS,
    });

    director.setScene('finish');
    await flush();
    expect(music.calls[2]).toEqual({
      src: '/repo/media/music/finish.mp3',
      loop: false,
      fadeMs: AMBIENT_FADE_MS,
    });
  });

  it('never restarts the game background for the same scene or a turn', async () => {
    const { music, director } = setup();
    director.setScene('game');
    await flush();
    expect(music.calls).toHaveLength(1);

    // The driver only calls setScene on phase changes; this proves the
    // director itself is also idempotent for the same scene.
    director.setScene('game');
    await flush();
    expect(music.calls).toHaveLength(1);

    // unlock() must not restart a track that is already playing.
    director.unlock();
    await flush();
    expect(music.calls).toHaveLength(1);
    expect(music.unlocked).toBe(1);
  });

  it('stops ambient audio when the scene becomes silent', async () => {
    const { music, director } = setup();
    director.setScene('game');
    await flush();
    director.setScene('silent');
    await flush();
    expect(music.stopped).toBe(1);
    expect(music.isPlaying()).toBe(false);
  });
});

describe('pause, recovery and autoplay', () => {
  it('does not autoplay a recovered scene until resume', async () => {
    const { music, director } = setup();

    director.setPaused(true);
    director.setScene('game');
    await flush();
    expect(music.calls).toHaveLength(0);

    director.setPaused(false);
    await flush();
    expect(music.calls).toEqual([
      {
        src: '/repo/media/music/background.mp3',
        loop: true,
        fadeMs: AMBIENT_FADE_MS,
      },
    ]);
  });

  it('pauses and resumes the same track without restarting it', async () => {
    const { music, sfx, director } = setup();
    director.setScene('game');
    await flush();
    expect(music.calls).toHaveLength(1);

    director.setPaused(true);
    expect(music.paused).toBe(true);
    expect(sfx.stopped).toBe(1);

    director.setPaused(false);
    expect(music.paused).toBe(false);
    expect(music.calls).toHaveLength(1);
  });

  it('stops everything while a recovery dialog owns the UI', async () => {
    const { music, sfx, director } = setup();
    director.setScene('game');
    await flush();
    director.stopAll();
    expect(music.stopped).toBe(1);
    expect(sfx.stopped).toBe(1);
  });
});

describe('volumes and ducking', () => {
  it('starts at presenter 100%, music 25% and effects 45%', () => {
    const { music, sfx } = setup();
    expect(DEFAULT_CONFIG.voiceVolume).toBe(1);
    expect(DEFAULT_CONFIG.musicVolume).toBe(0.25);
    expect(DEFAULT_CONFIG.sfxVolume).toBe(0.45);
    expect(music.volume).toBe(0.25);
    expect(sfx.volume).toBe(0.45);
  });

  it('applies volume changes to both ambient channels', () => {
    const { music, sfx, director } = setup();
    director.updateConfig({
      ...DEFAULT_CONFIG,
      musicVolume: 0.5,
      sfxVolume: 0.2,
    });
    expect(music.volume).toBe(0.5);
    expect(sfx.volume).toBe(0.2);
  });

  it('ducks music and effects softly while the presenter speaks', () => {
    const { music, sfx, director } = setup();
    expect(DUCK_FACTOR).toBeGreaterThan(0);
    expect(DUCK_FACTOR).toBeLessThan(1);
    expect(effectiveVolume(0.25, true)).toBeCloseTo(0.25 * DUCK_FACTOR);
    expect(effectiveVolume(0.45, true)).toBeCloseTo(0.45 * DUCK_FACTOR);
    expect(effectiveVolume(0.25, false)).toBeCloseTo(0.25);

    director.setDucked(true);
    expect(music.ducked).toBe(true);
    expect(sfx.ducked).toBe(true);

    director.setDucked(false);
    expect(music.ducked).toBe(false);
    expect(sfx.ducked).toBe(false);
  });
});

describe('effect cues', () => {
  it('maps spin, reveal, opening and the special action cues explicitly', () => {
    const { sfx, director } = setup();

    director.playSfx('spin');
    director.playSfx('reveal');
    director.playSfx('opening');
    director.playSfx('action', 'bloquea-regalo');
    director.playSfx('action', 'pierdes-turno');
    director.playSfx('action', 'vuelve-girar');

    expect(sfx.calls).toEqual([
      '/repo/media/sfx/spin.mp3',
      '/repo/media/sfx/reveal.mp3',
      '/repo/media/audio/sfx/attention.mp3',
      '/repo/media/sfx/lock.mp3',
      '/repo/media/sfx/skip.mp3',
      '/repo/media/sfx/respin.mp3',
    ]);
  });

  it('silences and resumes only the music for the collective opening', async () => {
    const { music, sfx, director } = setup();
    director.setScene('game');
    await flush();
    expect(music.calls).toHaveLength(1);

    director.setMusicSilenced(true);
    expect(music.paused).toBe(true);
    // Effects stay available for the authorized attention cue.
    director.playSfx('opening');
    expect(sfx.calls).toEqual(['/repo/media/audio/sfx/attention.mp3']);

    director.setMusicSilenced(false);
    expect(music.paused).toBe(false);
    expect(music.calls).toHaveLength(1);
  });

  it('stays silent for actions without a mapped cue', () => {
    const { sfx, director } = setup();
    director.playSfx('action', 'cambia-regalo');
    director.playSfx('action', 'custom-1');
    expect(sfx.calls).toEqual([]);
  });

  it('does not start effects while paused', () => {
    const { sfx, director } = setup();
    director.setPaused(true);
    director.playSfx('spin');
    expect(sfx.calls).toEqual([]);
  });
});
