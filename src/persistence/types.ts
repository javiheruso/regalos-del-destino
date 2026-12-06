import type { ActionDefinition } from '../domain/actions';
import type { CursorMap } from '../domain/comments';
import type { SessionConfig } from '../domain/session';
import type { GameState } from '../engine/types';

export type AssetKind = 'image' | 'audio';

export interface StoredAsset {
  id: string;
  kind: AssetKind;
  mime: string;
  blob: Blob;
  createdAt: number;
}

export interface GameSnapshot {
  state: GameState;
  cursors: CursorMap;
  savedAt: number;
}

/** Settings plus the migration provenance needed by the boot path. */
export interface LoadedSettings {
  config: SessionConfig;
  migratedFromV1: boolean;
}

export interface GameRepository {
  loadSettings(): Promise<SessionConfig | null>;
  loadSettingsWithMeta(): Promise<LoadedSettings | null>;
  saveSettings(config: SessionConfig): Promise<void>;
  loadActions(): Promise<ActionDefinition[] | null>;
  saveActions(actions: ActionDefinition[]): Promise<void>;
  putAsset(asset: StoredAsset): Promise<void>;
  getAsset(id: string): Promise<StoredAsset | null>;
  listAssets(): Promise<StoredAsset[]>;
  deleteAsset(id: string): Promise<void>;
  loadSnapshot(): Promise<GameSnapshot | null>;
  saveSnapshot(snapshot: GameSnapshot): Promise<void>;
  clearSnapshot(): Promise<void>;
  clearAll(): Promise<void>;
}

/** Raised when the browser refuses a write because storage is full. */
export class StorageQuotaError extends Error {
  constructor(message = 'No hay espacio de almacenamiento suficiente.') {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

export class StorageUnavailableError extends Error {
  constructor(message = 'El almacenamiento local no está disponible.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

function isQuotaName(name: string): boolean {
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    name === 'QuotaExceeded'
  );
}

export function normalizeStorageError(error: unknown): Error {
  if (error instanceof StorageQuotaError) return error;
  if (error instanceof StorageUnavailableError) return error;
  if (error instanceof DOMException) {
    if (isQuotaName(error.name) || error.code === 22) {
      return new StorageQuotaError();
    }
    return new StorageUnavailableError(error.message || undefined);
  }
  if (error instanceof Error) {
    if (isQuotaName(error.name)) return new StorageQuotaError();
    return error;
  }
  return new StorageUnavailableError();
}

export function isQuotaError(error: unknown): error is StorageQuotaError {
  return error instanceof StorageQuotaError;
}
