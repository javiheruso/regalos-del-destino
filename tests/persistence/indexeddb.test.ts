// @vitest-environment node
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG } from '../../src/domain/session';
import { createInitialState } from '../../src/engine/reducer';
import { IndexedDbGameRepository } from '../../src/persistence/indexeddb';
import {
  isQuotaError,
  normalizeStorageError,
  StorageQuotaError,
  type GameSnapshot,
  type StoredAsset,
} from '../../src/persistence/types';
import {
  parseStoredActions,
  parseStoredSettings,
  parseStoredSnapshot,
} from '../../src/persistence/validation';

let databaseCounter = 0;

function createRepo(): IndexedDbGameRepository {
  databaseCounter += 1;
  return new IndexedDbGameRepository(`regalos-test-${databaseCounter}`);
}

function asset(id: string): StoredAsset {
  return {
    id,
    kind: 'image',
    mime: 'image/png',
    blob: new Blob(['hello'], { type: 'image/png' }),
    createdAt: 1,
  };
}

describe('IndexedDB repository', () => {
  it('persists settings across a new connection', async () => {
    const name = `regalos-settings-${Date.now()}`;
    const repo = new IndexedDbGameRepository(name);
    await repo.saveSettings({ ...DEFAULT_CONFIG, players: 4 });
    const reopened = new IndexedDbGameRepository(name);
    const loaded = await reopened.loadSettings();
    expect(loaded?.players).toBe(4);
  });

  it('returns null before anything is stored', async () => {
    const repo = createRepo();
    expect(await repo.loadSettings()).toBeNull();
    expect(await repo.loadActions()).toBeNull();
    expect(await repo.loadSnapshot()).toBeNull();
  });

  it('persists the edited action list', async () => {
    const repo = createRepo();
    const actions = createFactoryActions();
    actions[0] = { ...actions[0], name: 'Personalizada', active: false };
    await repo.saveActions(actions);
    const loaded = await repo.loadActions();
    expect(loaded?.[0]?.name).toBe('Personalizada');
    expect(loaded?.[0]?.active).toBe(false);
  });

  it('stores, lists and deletes blobs', async () => {
    const repo = createRepo();
    await repo.putAsset(asset('img-1'));
    await repo.putAsset(asset('img-2'));
    const all = await repo.listAssets();
    expect(all.map((item) => item.id).sort()).toEqual(['img-1', 'img-2']);
    const one = await repo.getAsset('img-1');
    expect(one?.mime).toBe('image/png');
    expect(one?.blob.size).toBeGreaterThan(0);
    await repo.deleteAsset('img-1');
    expect(await repo.getAsset('img-1')).toBeNull();
  });

  it('saves, restores and clears a game snapshot', async () => {
    const repo = createRepo();
    const snapshot: GameSnapshot = {
      state: createInitialState(),
      cursors: { spin: 2 },
      savedAt: 123,
    };
    await repo.saveSnapshot(snapshot);
    const loaded = await repo.loadSnapshot();
    expect(loaded?.cursors.spin).toBe(2);
    expect(loaded?.savedAt).toBe(123);
    expect(loaded?.state.phase).toBe('welcome');
    await repo.clearSnapshot();
    expect(await repo.loadSnapshot()).toBeNull();
  });

  it('clears every store', async () => {
    const repo = createRepo();
    await repo.saveSettings(DEFAULT_CONFIG);
    await repo.saveActions(createFactoryActions());
    await repo.putAsset(asset('img-1'));
    await repo.saveSnapshot({
      state: createInitialState(),
      cursors: {},
      savedAt: 1,
    });
    await repo.clearAll();
    expect(await repo.loadSettings()).toBeNull();
    expect(await repo.loadActions()).toBeNull();
    expect(await repo.listAssets()).toEqual([]);
    expect(await repo.loadSnapshot()).toBeNull();
  });
});

describe('stored data validation and versioning', () => {
  it('round-trips through a version envelope', async () => {
    const repo = createRepo();
    await repo.saveSettings(DEFAULT_CONFIG);
    await repo.saveActions(createFactoryActions());
    await repo.saveSnapshot({
      state: createInitialState(),
      cursors: {},
      savedAt: 1,
    });
    expect((await repo.loadSettings())?.players).toBe(DEFAULT_CONFIG.players);
    expect(await repo.loadActions()).toHaveLength(10);
    expect((await repo.loadSnapshot())?.savedAt).toBe(1);
  });

  it('ignores corrupt or wrongly versioned records', async () => {
    const name = `regalos-corrupt-${Date.now()}`;
    const repo = new IndexedDbGameRepository(name);
    // Force the database/stores to be created first.
    await repo.loadSettings();

    const db = await openDB(name, 1);
    await db.put('settings', { version: 999, data: DEFAULT_CONFIG }, 'singleton');
    await db.put('actions', { version: 1, data: 'not-an-array' }, 'current');
    await db.put('game', { version: 1, data: { state: {} } }, 'singleton');
    db.close();

    expect(await repo.loadSettings()).toBeNull();
    expect(await repo.loadActions()).toBeNull();
    expect(await repo.loadSnapshot()).toBeNull();
  });

  it('defaults the music volume for settings stored before ambient music', () => {
    const { musicVolume: _musicVolume, ...legacy } = DEFAULT_CONFIG;
    const parsed = parseStoredSettings({ version: 1, data: legacy });
    expect(parsed?.musicVolume).toBe(0.25);
    expect(parsed?.voiceVolume).toBe(DEFAULT_CONFIG.voiceVolume);
    expect(parsed?.sfxVolume).toBe(DEFAULT_CONFIG.sfxVolume);
  });

  it('rejects invalid shapes and unsupported versions in the parsers', () => {
    expect(parseStoredSettings({ version: 1, data: { players: 1 } })).toBeNull();
    expect(parseStoredSettings({ version: 2, data: DEFAULT_CONFIG })).toBeNull();
    expect(parseStoredActions({ version: 1, data: [{ id: '' }] })).toBeNull();
    expect(parseStoredSnapshot({ version: 1, data: { state: null } })).toBeNull();
  });
});

describe('storage errors', () => {
  it('maps a quota DOMException to StorageQuotaError', () => {
    const error = normalizeStorageError(
      new DOMException('full', 'QuotaExceededError'),
    );
    expect(error).toBeInstanceOf(StorageQuotaError);
    expect(isQuotaError(error)).toBe(true);
  });

  it('maps a named Error to StorageQuotaError', () => {
    const error = new Error('full');
    error.name = 'QuotaExceededError';
    expect(normalizeStorageError(error)).toBeInstanceOf(StorageQuotaError);
  });

  it('keeps unrelated errors recognizable', () => {
    const error = normalizeStorageError(new Error('boom'));
    expect(error.message).toBe('boom');
    expect(isQuotaError(error)).toBe(false);
  });
});
