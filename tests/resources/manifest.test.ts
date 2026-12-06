/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createFactoryActions, FACTORY_ACTION_IDS } from '../../src/domain/actions';
import {
  createFallbackManifest,
  loadManifest,
  parseManifest,
  resolveActionMedia,
  resolveMediaUrl,
  resolveUiMedia,
  validateFactoryConsistency,
  type MediaManifest,
} from '../../src/resources/manifest';

const V2_IMAGE_IDS = new Set([
  'cambio-sentido',
  'salta-siguiente',
  'duelo',
  'triple-cambio',
  'publico-decide',
  'terremoto',
  'congelado',
  'rompe-escudo',
  'poder-decidir',
  'efecto-domino',
  'intercambia-otros',
]);

function manifest(patch: Partial<MediaManifest> = {}): MediaManifest {
  const actions = createFactoryActions().map((action) =>
    action.id === 'cambia-regalo'
      ? {
          id: action.id,
          name: action.name,
          type: action.type,
          order: action.order,
          image: 'images/actions/cambia-regalo.webp',
          audio: 'audio/actions/cambia-regalo.mp3',
          specific: ['audio/specific/cambia-regalo/01.mp3'],
        }
      : {
          id: action.id,
          name: action.name,
          type: action.type,
          order: action.order,
          image: null,
          audio: null,
          specific: [],
        },
  );
  return {
    version: 1,
    actions,
    ui: {
      logo: 'images/ui/logo.png',
      welcome: 'images/ui/bienvenida.webp',
      stage: 'images/ui/escenario.webp',
      finish: 'images/ui/final.webp',
    },
    music: { welcome: null, background: null, finish: null },
    events: { lastRound: null, lastTurn: null, lastMinute: null },
    finalStretch: [],
    intro: 'audio/intro.mp3',
    final: 'audio/final.mp3',
    spin: ['audio/spin/01.mp3'],
    wait: ['audio/wait/01.mp3'],
    sfx: { spin: null, reveal: null, actions: {} },
    ...patch,
  };
}

describe('manifest parsing', () => {
  it('accepts a valid manifest without warnings', () => {
    const result = parseManifest(manifest());
    expect(result.error).toBeNull();
    expect(result.manifest.actions[0]?.id).toBe('cambia-regalo');
    expect(result.warnings).toEqual([]);
  });

  it('accepts both version 1 and version 2', () => {
    expect(parseManifest(manifest()).manifest.version).toBe(1);
    expect(parseManifest(manifest({ version: 2 })).manifest.version).toBe(2);
  });

  it('falls back to a playable manifest when the shape is invalid', () => {
    const result = parseManifest({ version: 1, actions: 'nope' });
    expect(result.error).toContain('no es válido');
    expect(result.manifest.actions).toHaveLength(20);
    expect(result.manifest.version).toBe(2);
    expect(result.manifest.intro).toBeNull();
    expect(result.manifest.phases?.opening).toBeNull();
  });

  it('warns when factory declarations drift, without changing behavior', () => {
    const warnings = validateFactoryConsistency(manifest({ actions: [] }));
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.join(' ')).toContain('cambia-regalo');
  });

  it('warns on mismatched factory type and order', () => {
    const drifted = createFactoryActions().map((action) => ({
      id: action.id,
      name: action.name,
      type: action.id === 'vuelve-girar' ? ('normal' as const) : action.type,
      order: action.order + 10,
      image: null,
      audio: null,
      specific: [],
    }));
    const warnings = validateFactoryConsistency(
      parseManifest({ ...manifest(), actions: drifted }).manifest,
    );
    expect(warnings.some((warning) => warning.includes('Tipo'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('Orden'))).toBe(true);
  });
});

describe('manifest loading', () => {
  it('loads and validates the manifest from the base URL', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(manifest())));
    const result = await loadManifest(fetchImpl, '/app/');
    expect(fetchImpl).toHaveBeenCalledWith('/app/media/manifest.json', {
      cache: 'no-cache',
    });
    expect(result.manifest.intro).toBe('audio/intro.mp3');
  });

  it('returns a fallback on HTTP error', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }));
    const result = await loadManifest(fetchImpl, '/');
    expect(result.error).toContain('404');
    expect(result.manifest.actions).toHaveLength(20);
  });

  it('returns a fallback when fetch rejects', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    const result = await loadManifest(fetchImpl, '/');
    expect(result.error).toContain('No se pudo cargar');
  });

  it('fallback manifest declares no audio and no fabricated resources', () => {
    const fallback = createFallbackManifest();
    expect(fallback.version).toBe(2);
    expect(fallback.actions).toHaveLength(20);
    expect(fallback.intro).toBeNull();
    expect(fallback.final).toBeNull();
    expect(fallback.spin).toEqual([]);
    expect(fallback.ui).toEqual({
      logo: null,
      welcome: null,
      stage: null,
      finish: null,
    });
    expect(fallback.music).toEqual({
      welcome: null,
      background: null,
      finish: null,
    });
    expect(fallback.phases).toEqual({ opening: null });
    expect(fallback.events).toEqual({
      lastRound: null,
      lastTurn: null,
      lastMinute: null,
    });
    expect(fallback.finalStretch).toEqual([]);
    expect(fallback.sfx).toEqual({
      spin: null,
      reveal: null,
      opening: null,
      actions: {},
    });
    expect(fallback.actions.every((a) => a.audio === null)).toBe(true);
  });
});

describe('media resolution', () => {
  it('lets local overrides win over the manifest', () => {
    const action = createFactoryActions()[0];
    const overridden = {
      ...action,
      image: 'asset:img-1',
      audio: 'asset:aud-1',
      specific: ['asset:spec-1'],
    };
    const media = resolveActionMedia(overridden, manifest());
    expect(media).toEqual({
      image: 'asset:img-1',
      audio: 'asset:aud-1',
      specific: ['asset:spec-1'],
    });
  });

  it('falls back to manifest refs when the action has no override', () => {
    const action = createFactoryActions()[0];
    const media = resolveActionMedia(action, manifest());
    expect(media.image).toBe('images/actions/cambia-regalo.webp');
    expect(media.audio).toBe('audio/actions/cambia-regalo.mp3');
    expect(media.specific).toHaveLength(1);
  });

  it('resolves refs against the deploy base and asset map', () => {
    expect(resolveMediaUrl('/repo/', 'images/a.webp')).toBe('/repo/media/images/a.webp');
    expect(resolveMediaUrl('/repo/', '/images/a.webp')).toBe('/repo/media/images/a.webp');
    expect(resolveMediaUrl('/', 'audio/x.mp3')).toBe('/media/audio/x.mp3');
    expect(resolveMediaUrl('/', null)).toBeNull();
    expect(resolveMediaUrl('/', 'asset:abc', { abc: 'blob:http://x/1' })).toBe(
      'blob:http://x/1',
    );
    expect(resolveMediaUrl('/', 'asset:missing')).toBeNull();
    expect(resolveMediaUrl('/', 'https://cdn/x.mp3')).toBe('https://cdn/x.mp3');
  });

  it('resolves the decorative UI artwork against the deploy base', () => {
    expect(resolveUiMedia(manifest(), '/repo/')).toEqual({
      logo: '/repo/media/images/ui/logo.png',
      welcome: '/repo/media/images/ui/bienvenida.webp',
      stage: '/repo/media/images/ui/escenario.webp',
      finish: '/repo/media/images/ui/final.webp',
    });
    expect(
      resolveUiMedia(
        manifest({ ui: { logo: null, welcome: null, stage: null, finish: null } }),
        '/',
      ),
    ).toEqual({
      logo: null,
      welcome: null,
      stage: null,
      finish: null,
    });
  });
});

const REPO_ROOT = process.cwd();
const MEDIA_ROOT = join(REPO_ROOT, 'public', 'media');

function readMedia(relativePath: string): Buffer {
  return readFileSync(join(MEDIA_ROOT, relativePath));
}

interface WebpInfo {
  width: number;
  height: number;
  alpha: boolean | null;
}

function webpChunks(buffer: Buffer): Map<string, Buffer> {
  const chunks = new Map<string, Buffer>();
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    chunks.set(fourcc, buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size + (size & 1);
  }
  return chunks;
}

function readWebpInfo(buffer: Buffer): WebpInfo {
  expect(buffer.toString('ascii', 0, 4)).toBe('RIFF');
  expect(buffer.toString('ascii', 8, 12)).toBe('WEBP');
  const chunks = webpChunks(buffer);
  const vp8l = chunks.get('VP8L');
  if (vp8l) {
    let bitPosition = 0;
    const readBits = (count: number): number => {
      let value = 0;
      for (let i = 0; i < count; i += 1) {
        const byte = vp8l[1 + (bitPosition >> 3)] ?? 0;
        const bit = (byte >> (bitPosition & 7)) & 1;
        value |= bit << i;
        bitPosition += 1;
      }
      return value;
    };
    const width = readBits(14) + 1;
    const height = readBits(14) + 1;
    const alpha = Boolean(readBits(1));
    return { width, height, alpha };
  }
  const vp8 = chunks.get('VP8 ');
  if (vp8) {
    return {
      width: vp8.readUInt16LE(6) & 0x3fff,
      height: vp8.readUInt16LE(8) & 0x3fff,
      alpha: null,
    };
  }
  const vp8x = chunks.get('VP8X');
  if (vp8x) {
    const width = 1 + (vp8x[4] | (vp8x[5] << 8) | (vp8x[6] << 16));
    const height = 1 + (vp8x[7] | (vp8x[8] << 8) | (vp8x[9] << 16));
    return { width, height, alpha: Boolean(vp8x[0] & 0x10) };
  }
  throw new Error('Unsupported WebP layout');
}

function readPngInfo(buffer: Buffer): {
  signature: boolean;
  width: number;
  height: number;
  colorType: number;
} {
  return {
    signature: buffer
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    colorType: buffer[25],
  };
}

const shipped = parseManifest(
  JSON.parse(readFileSync(join(MEDIA_ROOT, 'manifest.json'), 'utf8')),
);

describe('shipped media pack', () => {
  it('parses the real manifest without errors or factory drift', () => {
    expect(shipped.error).toBeNull();
    expect(shipped.warnings).toEqual([]);
    expect(shipped.manifest.version).toBe(2);
    expect(shipped.manifest.actions).toHaveLength(FACTORY_ACTION_IDS.length);
    expect(shipped.manifest.actions).toHaveLength(20);
    for (const [index, factoryId] of FACTORY_ACTION_IDS.entries()) {
      const action = shipped.manifest.actions[index];
      expect(action?.id).toBe(factoryId);
      expect(action?.order).toBe(index);
    }
  });

  it('renames only the visible Venganza action', () => {
    const action = shipped.manifest.actions.find((a) => a.id === 'intercambia-otros');
    expect(action?.name).toBe('Venganza');
    expect(action?.type).toBe('normal');
    expect(action?.image).toBe('images/actions/intercambia-otros.webp');
  });

  it('maps every factory action to an existing WebP image with the accepted format', () => {
    for (const action of shipped.manifest.actions) {
      expect(action.image).toMatch(/^images\/actions\/[a-z-]+\.webp$/);
      expect(action.image).not.toMatch(/\.svg$/);
      const info = readWebpInfo(readMedia(action.image as string));
      if (V2_IMAGE_IDS.has(action.id)) {
        // Accepted 3:2 lossy VP8 pack, displayed with object-fit: contain.
        expect(info.width).toBe(1536);
        expect(info.height).toBe(1024);
        expect(info.alpha).not.toBe(true);
      } else {
        // Original 4:3 lossless WebP pack with alpha.
        expect(info.width).toBe(1448);
        expect(info.height).toBe(1086);
        expect(info.alpha).toBe(true);
      }
    }
  });

  it('declares only existing UI artwork with the approved resolutions', () => {
    const { ui } = shipped.manifest;
    expect(ui.logo).toBe('images/ui/logo.png');
    expect(ui.welcome).toBe('images/ui/bienvenida.webp');
    expect(ui.stage).toBe('images/ui/escenario.webp');
    expect(ui.finish).toBe('images/ui/final.webp');

    const logo = readPngInfo(readMedia(ui.logo as string));
    expect(logo.signature).toBe(true);
    expect(logo.width).toBe(1536);
    expect(logo.height).toBe(1024);
    expect(logo.colorType).toBe(6);

    for (const ref of [ui.welcome, ui.stage, ui.finish]) {
      const info = readWebpInfo(readMedia(ref as string));
      expect(info.width).toBe(1672);
      expect(info.height).toBe(941);
    }
  });

  it('declares the collective-opening narration', () => {
    expect(shipped.manifest.phases?.opening).toBe(
      'audio/events/apertura-colectiva.mp3',
    );
  });
});

const AUDIO_ROOT = join(MEDIA_ROOT, 'audio');
const MP3_PRECACHE_LIMIT = 5 * 1024 * 1024;

function audioRefs(manifest: MediaManifest): string[] {
  const refs = [
    manifest.intro,
    manifest.final,
    manifest.phases?.opening ?? null,
    manifest.events.lastRound,
    manifest.events.lastTurn,
    manifest.events.lastMinute,
    ...manifest.finalStretch,
    ...manifest.spin,
    ...manifest.wait,
  ].filter((ref): ref is string => ref !== null);
  for (const action of manifest.actions) {
    if (action.audio) refs.push(action.audio);
    refs.push(...action.specific);
  }
  return refs;
}

function assertMp3(buffer: Buffer): void {
  expect(buffer.length).toBeGreaterThan(0);
  // Every delivered file is an ID3-tagged MPEG audio stream. This proves the
  // file is a real MP3 container rather than a renamed placeholder.
  expect(buffer.toString('ascii', 0, 3)).toBe('ID3');
  expect(buffer.length).toBeLessThanOrEqual(MP3_PRECACHE_LIMIT);
}

describe('shipped narration inventory', () => {
  it('declares intro, final, opening, events, final-stretch, 20 mains, 40 spin, 40 wait and 5 specific per action', () => {
    expect(shipped.manifest.intro).toBe('audio/intro.mp3');
    expect(shipped.manifest.final).toBe('audio/final.mp3');
    expect(shipped.manifest.events).toEqual({
      lastRound: 'audio/events/ultima-ronda.mp3',
      lastTurn: 'audio/events/ultimo-turno.mp3',
      lastMinute: 'audio/events/ultimo-minuto.mp3',
    });
    expect(shipped.manifest.finalStretch).toHaveLength(10);
    expect(shipped.manifest.finalStretch[0]).toBe('audio/final-stretch/01.mp3');
    expect(shipped.manifest.finalStretch[9]).toBe('audio/final-stretch/10.mp3');
    expect(shipped.manifest.spin).toHaveLength(40);
    expect(shipped.manifest.wait).toHaveLength(40);
    expect(shipped.manifest.spin[0]).toBe('audio/spin/01.mp3');
    expect(shipped.manifest.spin[39]).toBe('audio/spin/40.mp3');
    expect(shipped.manifest.wait[0]).toBe('audio/wait/01.mp3');
    expect(shipped.manifest.wait[39]).toBe('audio/wait/40.mp3');

    for (const [index, factoryId] of FACTORY_ACTION_IDS.entries()) {
      const action = shipped.manifest.actions[index];
      expect(action?.audio).toBe(`audio/actions/${factoryId}.mp3`);
      expect(action?.specific).toHaveLength(5);
      expect(action?.specific[0]).toBe(`audio/specific/${factoryId}/01.mp3`);
      expect(action?.specific[4]).toBe(`audio/specific/${factoryId}/05.mp3`);
    }
  });

  it('declares exactly 216 existing, non-empty MP3 narration files', () => {
    const declared = audioRefs(shipped.manifest);
    expect(declared).toHaveLength(216);
    expect(new Set(declared).size).toBe(216);

    for (const ref of declared) {
      expect(ref).toMatch(/^audio\/.+\.mp3$/);
      const absolute = join(MEDIA_ROOT, ref);
      expect(existsSync(absolute)).toBe(true);
      assertMp3(readFileSync(absolute));
    }
  });

  it('ships no undeclared narration files and no oversized entries', () => {
    const onDisk = (readdirSync(AUDIO_ROOT, { recursive: true }) as string[])
      .filter((entry) => entry.endsWith('.mp3'))
      .filter((entry) => !entry.startsWith(`sfx${sep}`))
      .map((entry) => relative(MEDIA_ROOT, join(AUDIO_ROOT, entry)).split(sep).join('/'));
    expect(onDisk).toHaveLength(216);
    expect([...onDisk].sort()).toEqual([...audioRefs(shipped.manifest)].sort());

    for (const ref of audioRefs(shipped.manifest)) {
      const { length } = readFileSync(join(MEDIA_ROOT, ref));
      expect(length).toBeLessThanOrEqual(MP3_PRECACHE_LIMIT);
    }
  });

  it('declares the three music tracks and six sound effects', () => {
    expect(shipped.manifest.music).toEqual({
      welcome: 'music/welcome.mp3',
      background: 'music/background.mp3',
      finish: 'music/finish.mp3',
    });
    expect(shipped.manifest.sfx).toEqual({
      spin: 'sfx/spin.mp3',
      reveal: 'sfx/reveal.mp3',
      opening: 'audio/sfx/attention.mp3',
      actions: {
        'bloquea-regalo': 'sfx/lock.mp3',
        'pierdes-turno': 'sfx/skip.mp3',
        'vuelve-girar': 'sfx/respin.mp3',
      },
    });
  });

  it('ships exactly the nine declared non-narration files as non-empty MP3', () => {
    const musicRefs = Object.values(shipped.manifest.music).filter(
      (ref): ref is string => ref !== null,
    );
    const sfxRefs = [
      shipped.manifest.sfx.spin,
      shipped.manifest.sfx.reveal,
      shipped.manifest.sfx.opening ?? null,
      ...Object.values(shipped.manifest.sfx.actions),
    ].filter((ref): ref is string => ref !== null);
    expect(musicRefs).toHaveLength(3);
    expect(sfxRefs).toHaveLength(6);

    const declared = [...musicRefs, ...sfxRefs];
    expect(new Set(declared).size).toBe(9);
    for (const ref of declared) {
      expect(ref).toMatch(/^(music|sfx|audio\/sfx)\/.+\.mp3$/);
      const absolute = join(MEDIA_ROOT, ref);
      expect(existsSync(absolute)).toBe(true);
      assertMp3(readFileSync(absolute));
    }

    const musicOnDisk = (readdirSync(join(MEDIA_ROOT, 'music'), {
      recursive: true,
    }) as string[])
      .filter((entry) => entry.endsWith('.mp3'))
      .map((entry) => relative(MEDIA_ROOT, join(MEDIA_ROOT, 'music', entry)).split(sep).join('/'));
    const sfxOnDisk = (readdirSync(join(MEDIA_ROOT, 'sfx'), {
      recursive: true,
    }) as string[])
      .filter((entry) => entry.endsWith('.mp3'))
      .map((entry) => relative(MEDIA_ROOT, join(MEDIA_ROOT, 'sfx', entry)).split(sep).join('/'));
    const openingSfxOnDisk = (readdirSync(join(MEDIA_ROOT, 'audio', 'sfx'), {
      recursive: true,
    }) as string[])
      .filter((entry) => entry.endsWith('.mp3'))
      .map((entry) =>
        relative(MEDIA_ROOT, join(MEDIA_ROOT, 'audio', 'sfx', entry))
          .split(sep)
          .join('/'),
      );
    expect([...musicOnDisk].sort()).toEqual([...musicRefs].sort());
    expect([...sfxOnDisk].sort()).toEqual(
      [
        shipped.manifest.sfx.spin,
        shipped.manifest.sfx.reveal,
        ...Object.values(shipped.manifest.sfx.actions),
      ]
        .filter((ref): ref is string => ref !== null)
        .sort(),
    );
    expect(openingSfxOnDisk).toEqual(['audio/sfx/attention.mp3']);
  });

  it('keeps the PWA precache configured to include the delivered MP3s', () => {
    const viteConfig = readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('mp3');
    expect(viteConfig).toContain('maximumFileSizeToCacheInBytes');
    expect(viteConfig).toContain('5 * 1024 * 1024');
  });

  it('keeps the factory IDs, types, order and graphic refs unchanged', () => {
    for (const [index, factoryId] of FACTORY_ACTION_IDS.entries()) {
      const action = shipped.manifest.actions[index];
      const factory = createFactoryActions()[index];
      expect(action?.id).toBe(factoryId);
      expect(action?.type).toBe(factory?.type);
      expect(action?.order).toBe(index);
      expect(action?.image).toBe(`images/actions/${factoryId}.webp`);
    }
  });
});
