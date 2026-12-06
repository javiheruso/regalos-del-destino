import { describe, expect, it } from 'vitest';
import { createFactoryActions } from '../../src/domain/actions';
import {
  detectAssetKind,
  mimeError,
  newAssetId,
  validateMediaFile,
} from '../../src/app/mediaFile';
import { createInitialState } from '../../src/engine/reducer';
import {
  collectReferencedAssetIds,
  unreferencedAssetIds,
} from '../../src/persistence/assetRefs';
import {
  createSnapshot,
  isRecoverableSnapshot,
} from '../../src/persistence/snapshot';

describe('media file validation', () => {
  it('detects image and audio kinds', () => {
    expect(detectAssetKind('image/png')).toBe('image');
    expect(detectAssetKind('image/webp')).toBe('image');
    expect(detectAssetKind('audio/mpeg')).toBe('audio');
    expect(detectAssetKind('application/pdf')).toBeNull();
  });

  it('rejects unsupported image and audio MIME types', () => {
    expect(mimeError('image/gif', 'image')).toContain('PNG, JPEG o WebP');
    expect(mimeError('video/mp4', 'audio')).toContain('audio');
    expect(mimeError('audio/mpeg', 'audio')).toBeNull();
    expect(mimeError('image/jpeg', 'image')).toBeNull();
  });

  it('rejects an empty file before attempting to decode', async () => {
    const empty = new File([], 'empty.png', { type: 'image/png' });
    await expect(validateMediaFile(empty, 'image')).resolves.toContain(
      'vacío',
    );
  });

  it('generates unique asset ids', () => {
    expect(newAssetId()).not.toBe(newAssetId());
  });
});

describe('snapshot recovery rules', () => {
  it('does not offer welcome or finished games', () => {
    const welcome = createSnapshot(createInitialState(), {});
    expect(isRecoverableSnapshot(welcome)).toBe(false);
    const finished = createSnapshot(
      { ...createInitialState(), phase: 'finished' },
      {},
    );
    expect(isRecoverableSnapshot(finished)).toBe(false);
    expect(isRecoverableSnapshot(null)).toBe(false);
  });

  it('offers a running game and preserves cursors', () => {
    const running = createSnapshot(
      { ...createInitialState(), phase: 'executing-action' },
      { spin: 2 },
      123,
    );
    expect(isRecoverableSnapshot(running)).toBe(true);
    expect(running.cursors.spin).toBe(2);
    expect(running.savedAt).toBe(123);
  });
});

describe('asset reference collection', () => {
  it('collects image, audio, specific and extra refs', () => {
    const actions = [
      {
        ...createFactoryActions()[0],
        image: 'asset:img-1',
        audio: 'asset:aud-1',
        specific: ['asset:spec-1', 'audio/manifest.mp3'],
      },
    ];
    const referenced = collectReferencedAssetIds(actions, ['asset:result-1']);
    expect([...referenced].sort()).toEqual([
      'aud-1',
      'img-1',
      'result-1',
      'spec-1',
    ]);
  });

  it('reports only assets that nothing references', () => {
    const referenced = new Set(['keep']);
    expect(
      unreferencedAssetIds([{ id: 'keep' }, { id: 'stale' }], referenced),
    ).toEqual(['stale']);
  });
});
