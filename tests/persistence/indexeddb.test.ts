// @vitest-environment node
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createFactoryActions, ORIGINAL_FACTORY_ACTION_IDS } from '../../src/domain/actions';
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
  seedFactoryActionsForMigratedV1,
} from '../../src/persistence/validation';

function isOriginal(id: string): boolean {
  return (ORIGINAL_FACTORY_ACTION_IDS as readonly string[]).includes(id);
}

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
  it('round-trips through a version 3 envelope', async () => {
    const repo = createRepo();
    await repo.saveSettings(DEFAULT_CONFIG);
    await repo.saveActions(createFactoryActions());
    await repo.saveSnapshot({
      state: createInitialState(),
      cursors: {},
      savedAt: 1,
    });
    expect((await repo.loadSettings())?.players).toBe(DEFAULT_CONFIG.players);
    expect((await repo.loadSettings())?.phasesEnabled).toBe(true);
    expect(await repo.loadActions()).toHaveLength(20);
    expect((await repo.loadSnapshot())?.savedAt).toBe(1);
  });

  it('reports the migration provenance of a v1 settings record', async () => {
    const name = `regalos-migrated-${Date.now()}`;
    const repo = new IndexedDbGameRepository(name);
    await repo.loadSettings();
    const { phasesEnabled: _p, freezeTurns: _f, ...legacyConfig } = DEFAULT_CONFIG;
    const db = await openDB(name, 1);
    await db.put('settings', { version: 1, data: legacyConfig }, 'singleton');
    db.close();

    const loaded = await repo.loadSettingsWithMeta();
    expect(loaded?.migratedFromV1).toBe(true);
    expect(loaded?.config.phasesEnabled).toBe(false);
    expect(loaded?.config.freezeTurns).toBe(3);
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

  it('defaults the music volume and disables phases for v1 settings', () => {
    const { musicVolume: _musicVolume, ...legacy } = DEFAULT_CONFIG;
    const {
      phasesEnabled: _p,
      freezeTurns: _f,
      ...v1Config
    } = legacy as unknown as Record<string, unknown>;
    const parsed = parseStoredSettings({ version: 1, data: v1Config });
    expect(parsed?.musicVolume).toBe(0.25);
    expect(parsed?.voiceVolume).toBe(DEFAULT_CONFIG.voiceVolume);
    expect(parsed?.sfxVolume).toBe(DEFAULT_CONFIG.sfxVolume);
    expect(parsed?.phasesEnabled).toBe(false);
    expect(parsed?.freezeTurns).toBe(3);
  });

  it('rejects invalid shapes and unsupported versions in the parsers', () => {
    expect(parseStoredSettings({ version: 1, data: { players: 1 } })).toBeNull();
    expect(parseStoredSettings({ version: 4, data: DEFAULT_CONFIG })).toBeNull();
    expect(parseStoredSettings({ version: 2, data: { players: 1 } })).toBeNull();
    expect(parseStoredSettings({ version: 3, data: { players: 1 } })).toBeNull();
    expect(parseStoredActions({ version: 1, data: [{ id: '' }] })).toBeNull();
    expect(parseStoredSnapshot({ version: 1, data: { state: null } })).toBeNull();
  });

  it('rejects a v2 settings record outside the freeze limit', () => {
    expect(
      parseStoredSettings({
        version: 2,
        data: { ...DEFAULT_CONFIG, freezeTurns: 11 },
      }),
    ).toBeNull();
  });

  it('normalizes stored weights without losing action personalizations', () => {
    const actions = createFactoryActions().map((action) => {
      if (action.id === 'duelo') {
        return {
          ...action,
          name: 'Duelo casero',
          image: 'asset:custom-image',
          specific: ['asset:custom-audio'],
          weights: { discovery: -3, conquest: 150.4 },
        };
      }
      if (action.id === 'terremoto') {
        return { ...action, weights: { discovery: 7, conquest: 23 } };
      }
      return action;
    });

    const parsed = parseStoredActions({ version: 2, data: actions });
    const target = parsed?.find((action) => action.id === 'duelo');
    expect(target?.weights).toEqual({ discovery: 0, conquest: 100 });
    expect(target?.name).toBe('Duelo casero');
    expect(target?.image).toBe('asset:custom-image');
    expect(target?.specific).toEqual(['asset:custom-audio']);
    expect(
      parsed?.find((action) => action.id === 'terremoto')?.weights,
    ).toEqual({ discovery: 7, conquest: 23 });
  });

  it('normalizes fractional snapshot weights on load', () => {
    const state = createInitialState();
    const actions = state.actions.map((action) =>
      action.id === 'duelo'
        ? { ...action, weights: { discovery: 12.7, conquest: -0.2 } }
        : action,
    );
    const parsed = parseStoredSnapshot({
      version: 3,
      data: { state: { ...state, actions }, cursors: {}, savedAt: 1 },
    });
    expect(
      parsed?.state.actions.find((action) => action.id === 'duelo')?.weights,
    ).toEqual({ discovery: 13, conquest: 0 });
  });

  it('migrates a v1 action list to 20 actions with new ones inactive', () => {
    const v1Actions = createFactoryActions()
      .filter((action) => isOriginal(action.id))
      .map(({ effect: _e, weights: _w, ...action }) => ({
        ...action,
        // Simulate the deprecated name stored by a V1 default catalog.
        name:
          action.id === 'intercambia-otros'
            ? 'Intercambia los regalos de otras dos personas'
            : action.name,
      }));
    const migrated = parseStoredActions({ version: 1, data: v1Actions });
    expect(migrated).toHaveLength(20);
    const newIds = migrated?.filter((a) => !isOriginal(a.id));
    expect(newIds?.every((a) => a.active === false)).toBe(true);
    expect(migrated?.find((a) => a.id === 'intercambia-otros')?.name).toBe('Venganza');
    expect(migrated?.find((a) => a.id === 'congelado')?.effect).toBe('freeze');
  });

  it('preserves a user-edited intercambia-otros name during migration', () => {
    const v1Actions = createFactoryActions()
      .filter((action) => isOriginal(action.id))
      .map(({ effect: _e, weights: _w, ...action }) =>
        action.id === 'intercambia-otros'
          ? { ...action, name: 'Mi venganza casera' }
          : action,
      );
    const migrated = parseStoredActions({ version: 1, data: v1Actions });
    expect(migrated?.find((a) => a.id === 'intercambia-otros')?.name).toBe(
      'Mi venganza casera',
    );
  });

  it('seeds a migrated V1 catalog with the ten original actions active', () => {
    const seeded = seedFactoryActionsForMigratedV1();
    expect(seeded).toHaveLength(20);
    expect(
      seeded.filter((a) => isOriginal(a.id)),
    ).toHaveLength(10);
    expect(
      seeded
        .filter((a) => isOriginal(a.id))
        .every((a) => a.active),
    ).toBe(true);
    expect(
      seeded
        .filter((a) => !isOriginal(a.id))
        .every((a) => !a.active),
    ).toBe(true);
  });

  it('migrates a v1 snapshot to positional progress', () => {
    const state = createInitialState(DEFAULT_CONFIG, createFactoryActions());
    const {
      direction: _d,
      activeFreeze: _a,
      segment: _s,
      pendingSegment: _ps,
      openingDone: _o,
      ...legacyState
    } = state;
    const {
      phasesEnabled: _p,
      freezeTurns: _f,
      ...baseConfig
    } = state.config;
    const legacyConfig = { ...baseConfig, players: 4 };
    const v1Snapshot = {
      state: {
        ...legacyState,
        config: legacyConfig,
        actions: state.actions.filter((action) =>
          isOriginal(action.id),
        ),
        confirmedTurns: 5,
      },
      cursors: {},
      savedAt: 1,
    };
    const migrated = parseStoredSnapshot({ version: 1, data: v1Snapshot });
    expect(migrated?.state.confirmedTurns).toBe(5);
    expect(migrated?.state.round).toBe(2);
    expect(migrated?.state.player).toBe(1);
    expect(migrated?.state).not.toHaveProperty('confirmedByPlayer');
    expect(migrated?.state.direction).toBe(1);
    expect(migrated?.state.activeFreeze).toBeNull();
    expect(migrated?.state.openingDone).toBe(true);
    expect(migrated?.state.segment).toBe('discovery');
    expect(migrated?.state.finalStretchWarnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
    expect(migrated?.state.actions).toHaveLength(10);
  });

  it('migrates a v2 snapshot by dropping per-player counts', () => {
    const base = createInitialState(DEFAULT_CONFIG, createFactoryActions());
    const oldV2 = {
      ...base,
      config: { ...DEFAULT_CONFIG, players: 4, rounds: 3 },
      player: 3,
      confirmedTurns: 10,
      // Old quota model: min count 1 -> displayed round 2.
      confirmedByPlayer: [3, 3, 3, 1],
      round: 2,
    };
    const parsed = parseStoredSnapshot({
      version: 2,
      data: { state: oldV2, cursors: {}, savedAt: 1 },
    });
    expect(parsed?.state).not.toHaveProperty('confirmedByPlayer');
    expect(parsed?.state.confirmedTurns).toBe(10);
    // Positional model: 10 of 12 slots -> round 3.
    expect(parsed?.state.round).toBe(3);
    expect(parsed?.state.player).toBe(3);
  });

  it('rejects an incoherent v2 snapshot', () => {
    const state = createInitialState(DEFAULT_CONFIG, createFactoryActions());
    const broken = {
      state: {
        ...state,
        config: { ...DEFAULT_CONFIG, players: 4, rounds: 3 },
        confirmedTurns: 3,
        confirmedByPlayer: [0, 0, 0, 0],
      },
      cursors: {},
      savedAt: 1,
    };
    expect(parseStoredSnapshot({ version: 2, data: broken })).toBeNull();
  });

  it('defaults final-stretch warnings on an older v2 snapshot', () => {
    const state = createInitialState(DEFAULT_CONFIG, createFactoryActions());
    const { finalStretchWarnings: _w, ...legacyState } = state;
    const oldV2 = {
      ...legacyState,
      config: { ...DEFAULT_CONFIG, players: 4, rounds: 3 },
      confirmedByPlayer: [0, 0, 0, 0],
    };
    const parsed = parseStoredSnapshot({
      version: 2,
      data: { state: oldV2, cursors: {}, savedAt: 1 },
    });
    expect(parsed?.state.finalStretchWarnings).toEqual({
      lastRound: false,
      lastTurn: false,
      lastMinute: false,
    });
  });

  it('round-trips delivered final-stretch warnings', () => {
    const state = {
      ...createInitialState(DEFAULT_CONFIG, createFactoryActions()),
      finalStretchWarnings: {
        lastRound: true,
        lastTurn: false,
        lastMinute: true,
      },
    };
    const parsed = parseStoredSnapshot({
      version: 3,
      data: { state, cursors: { waitAlternation: 1 }, savedAt: 1 },
    });
    expect(parsed?.state.finalStretchWarnings).toEqual({
      lastRound: true,
      lastTurn: false,
      lastMinute: true,
    });
    expect(parsed?.cursors.waitAlternation).toBe(1);
  });

  it('rejects a current snapshot whose round does not match its slots', () => {
    const state = createInitialState(DEFAULT_CONFIG, createFactoryActions());
    const parsed = parseStoredSnapshot({
      version: 3,
      data: {
        state: {
          ...state,
          config: { ...DEFAULT_CONFIG, players: 4, rounds: 3 },
          confirmedTurns: 5,
          round: 1,
        },
        cursors: {},
        savedAt: 1,
      },
    });
    expect(parsed).toBeNull();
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
