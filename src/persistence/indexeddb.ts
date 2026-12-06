import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ActionDefinition } from '../domain/actions';
import type { SessionConfig } from '../domain/session';
import {
  normalizeStorageError,
  StorageUnavailableError,
  type GameRepository,
  type GameSnapshot,
  type LoadedSettings,
  type StoredAsset,
} from './types';
import {
  parseStoredActions,
  parseStoredAsset,
  parseStoredSettings,
  parseStoredSettingsDetailed,
  parseStoredSnapshot,
  wrapStored,
  type StoredEnvelope,
} from './validation';

interface RegalosDB extends DBSchema {
  settings: { key: string; value: StoredEnvelope<SessionConfig> };
  actions: { key: string; value: StoredEnvelope<ActionDefinition[]> };
  assets: { key: string; value: StoredAsset };
  game: { key: string; value: StoredEnvelope<GameSnapshot> };
  meta: { key: string; value: { key: string; value: unknown } };
}

const SETTINGS_KEY = 'singleton';
const ACTIONS_KEY = 'current';
const GAME_KEY = 'singleton';

export class IndexedDbGameRepository implements GameRepository {
  private readonly name: string;
  private readonly version: number;
  private dbPromise: Promise<IDBPDatabase<RegalosDB>> | null = null;

  constructor(name = 'regalos-del-destino', version = 1) {
    this.name = name;
    this.version = version;
  }

  private getDb(): Promise<IDBPDatabase<RegalosDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<RegalosDB>(this.name, this.version, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
          if (!db.objectStoreNames.contains('actions')) db.createObjectStore('actions');
          if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
          if (!db.objectStoreNames.contains('game')) db.createObjectStore('game');
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        },
      }).catch((error: unknown) => {
        throw new StorageUnavailableError(
          error instanceof Error ? error.message : undefined,
        );
      });
    }
    return this.dbPromise;
  }

  private async guard<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw normalizeStorageError(error);
    }
  }

  async loadSettings(): Promise<SessionConfig | null> {
    return this.guard(async () => {
      const db = await this.getDb();
      return parseStoredSettings(await db.get('settings', SETTINGS_KEY));
    });
  }

  async loadSettingsWithMeta(): Promise<LoadedSettings | null> {
    return this.guard(async () => {
      const db = await this.getDb();
      const result = parseStoredSettingsDetailed(
        await db.get('settings', SETTINGS_KEY),
      );
      if (!result.config) return null;
      return {
        config: result.config,
        migratedFromV1: result.migratedFromV1,
      };
    });
  }

  async saveSettings(config: SessionConfig): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.put('settings', wrapStored(config), SETTINGS_KEY);
    });
  }

  async loadActions(): Promise<ActionDefinition[] | null> {
    return this.guard(async () => {
      const db = await this.getDb();
      return parseStoredActions(await db.get('actions', ACTIONS_KEY));
    });
  }

  async saveActions(actions: ActionDefinition[]): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.put('actions', wrapStored(actions), ACTIONS_KEY);
    });
  }

  async putAsset(asset: StoredAsset): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.put('assets', asset, asset.id);
    });
  }

  async getAsset(id: string): Promise<StoredAsset | null> {
    return this.guard(async () => {
      const db = await this.getDb();
      return parseStoredAsset(await db.get('assets', id));
    });
  }

  async listAssets(): Promise<StoredAsset[]> {
    return this.guard(async () => {
      const db = await this.getDb();
      const stored: unknown[] = await db.getAll('assets');
      return stored
        .map((asset) => parseStoredAsset(asset))
        .filter((asset): asset is StoredAsset => asset !== null);
    });
  }

  async deleteAsset(id: string): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.delete('assets', id);
    });
  }

  async loadSnapshot(): Promise<GameSnapshot | null> {
    return this.guard(async () => {
      const db = await this.getDb();
      return parseStoredSnapshot(await db.get('game', GAME_KEY));
    });
  }

  async saveSnapshot(snapshot: GameSnapshot): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.put('game', wrapStored(snapshot), GAME_KEY);
    });
  }

  async clearSnapshot(): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.delete('game', GAME_KEY);
    });
  }

  async clearAll(): Promise<void> {
    return this.guard(async () => {
      const db = await this.getDb();
      await db.clear('settings');
      await db.clear('actions');
      await db.clear('assets');
      await db.clear('game');
      await db.clear('meta');
    });
  }
}

export async function deleteRepositoryDatabase(
  name = 'regalos-del-destino',
): Promise<void> {
  await deleteDB(name);
}
