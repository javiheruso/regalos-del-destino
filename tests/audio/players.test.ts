import { afterEach, describe, expect, it, vi } from 'vitest';
import { HtmlMusicPlayer } from '../../src/audio/music';
import { HtmlSfxPlayer } from '../../src/audio/sfx';

class FakeAudioElement {
  static instances: FakeAudioElement[] = [];

  preload = '';
  volume = 1;
  loop = false;
  src = '';
  paused = true;
  ended = false;
  playCalls = 0;
  loadCalls = 0;

  constructor() {
    FakeAudioElement.instances.push(this);
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = '';
  }

  load(): void {
    this.loadCalls += 1;
  }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeAudioElement.instances = [];
});

function useFakeAudio(): void {
  vi.stubGlobal('Audio', FakeAudioElement);
}

describe('HtmlMusicPlayer', () => {
  it('does not interrupt a playing track when the first gesture unlocks it', async () => {
    useFakeAudio();
    const player = new HtmlMusicPlayer();
    player.setVolume(0.25);

    await player.play('/media/music/welcome.mp3', { fadeMs: 0 });
    const element = FakeAudioElement.instances[0];
    expect(element?.src).toBe('/media/music/welcome.mp3');
    expect(player.isPlaying()).toBe(true);

    player.unlock();
    expect(element?.src).toBe('/media/music/welcome.mp3');
    expect(player.isPlaying()).toBe(true);
  });

  it('keeps a new track when a pending unlock prime resolves late', async () => {
    useFakeAudio();
    const player = new HtmlMusicPlayer();

    player.unlock();
    await player.play('/media/music/background.mp3', { loop: true, fadeMs: 0 });
    await flush();

    const element = FakeAudioElement.instances[0];
    expect(element?.src).toBe('/media/music/background.mp3');
    expect(element?.loop).toBe(true);
    expect(player.isPlaying()).toBe(true);
  });

  it('pauses and resumes the same source without restarting it', async () => {
    useFakeAudio();
    const player = new HtmlMusicPlayer();
    await player.play('/media/music/background.mp3', { loop: true, fadeMs: 0 });
    const element = FakeAudioElement.instances[0];

    player.pause();
    expect(element?.paused).toBe(true);
    const callsBefore = element?.playCalls ?? 0;

    player.resume();
    await flush();
    expect(element?.playCalls).toBe(callsBefore + 1);
    expect(element?.src).toBe('/media/music/background.mp3');
    expect(player.isPlaying()).toBe(true);
  });
});

describe('HtmlSfxPlayer', () => {
  it('replaces the previous effect instead of overlapping it', async () => {
    useFakeAudio();
    const player = new HtmlSfxPlayer();
    player.setVolume(0.45);

    await player.play('/media/sfx/spin.mp3');
    await player.play('/media/sfx/reveal.mp3');

    const element = FakeAudioElement.instances[0];
    expect(element?.src).toBe('/media/sfx/reveal.mp3');
    expect(element?.loop).toBe(false);
    expect(element?.volume).toBe(0.45);
    expect(element?.playCalls).toBe(2);
  });

  it('applies the duck factor to the effect volume', async () => {
    useFakeAudio();
    const player = new HtmlSfxPlayer();
    player.setVolume(0.45);
    await player.play('/media/sfx/spin.mp3');
    player.setDucked(true);
    const element = FakeAudioElement.instances[0];
    expect(element?.volume).toBeCloseTo(0.45 * 0.35);
  });
});
