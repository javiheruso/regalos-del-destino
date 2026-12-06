/**
 * Runtime validation and versioning for IndexedDB records.
 *
 * Every stored record is wrapped in a small version envelope. Records written
 * by an older/newer schema, or records with an invalid shape, are rejected and
 * the caller falls back to defaults instead of feeding corrupt data into the
 * engine or the UI.
 */
import { z } from 'zod';
import type { ActionDefinition } from '../domain/actions';
import type { SessionConfig } from '../domain/session';
import type { GameSnapshot, StoredAsset } from './types';

export const STORAGE_SCHEMA_VERSION = 1;

export interface StoredEnvelope<T> {
  version: number;
  data: T;
}

const actionTypeSchema = z.enum(['normal', 'repeat', 'lose']);
const completionModeSchema = z.enum(['rounds', 'time', 'first']);
const phaseSchema = z.enum([
  'welcome',
  'intro',
  'awaiting-spin',
  'spinning',
  'narrating-main',
  'executing-action',
  'spin-again',
  'finished',
]);

export const sessionConfigSchema = z.object({
  players: z.number().int().min(2),
  rounds: z.number().int().min(1),
  durationMinutes: z.number().positive(),
  completionMode: completionModeSchema,
  spinDurationMs: z.number().positive(),
  specificDelayMs: z.number().min(0),
  genericDelayMs: z.number().min(0),
  comments: z.object({
    spin: z.boolean(),
    specific: z.boolean(),
    generic: z.boolean(),
  }),
  voiceVolume: z.number().min(0).max(1),
  // Defaulted so settings and snapshots written before ambient music existed
  // keep loading with the approved music level instead of being discarded.
  musicVolume: z.number().min(0).max(1).default(0.25),
  sfxVolume: z.number().min(0).max(1),
});

export const actionSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  type: actionTypeSchema,
  order: z.number().int(),
  active: z.boolean(),
  isFactory: z.boolean(),
  image: z.string().nullable(),
  audio: z.string().nullable(),
  specific: z.array(z.string()),
});

const gameResultSchema = z.object({
  actionId: z.string().min(1),
  actionName: z.string(),
  actionType: actionTypeSchema,
  image: z.string().nullable(),
  audio: z.string().nullable(),
  specific: z.array(z.string()),
  turnToken: z.number().int().min(0),
});

export const gameStateSchema = z.object({
  phase: phaseSchema,
  config: sessionConfigSchema,
  actions: z.array(actionSchema),
  round: z.number().int().min(1),
  player: z.number().int().min(1),
  confirmedTurns: z.number().int().min(0),
  elapsedActiveMs: z.number().min(0),
  result: gameResultSchema.nullable(),
  pendingEnd: z.boolean(),
  paused: z.boolean(),
  audioBlocked: z.boolean(),
  turnToken: z.number().int().min(0),
  error: z.string().nullable(),
});

const cursorMapSchema = z.record(z.string(), z.number());

export const gameSnapshotSchema = z.object({
  state: gameStateSchema,
  cursors: cursorMapSchema,
  savedAt: z.number(),
});

const blobSchema = z.custom<Blob>(
  (value) => typeof Blob !== 'undefined' && value instanceof Blob,
  { message: 'El recurso guardado no es un Blob válido.' },
);

export const storedAssetSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['image', 'audio']),
  mime: z.string(),
  blob: blobSchema,
  createdAt: z.number(),
});

/** Wraps a record with the current schema version. */
export function wrapStored<T>(data: T): StoredEnvelope<T> {
  return { version: STORAGE_SCHEMA_VERSION, data };
}

function envelopeSchema<T extends z.ZodTypeAny>(data: T) {
  return z.object({
    version: z.literal(STORAGE_SCHEMA_VERSION),
    data,
  });
}

export function parseStoredSettings(input: unknown): SessionConfig | null {
  const parsed = envelopeSchema(sessionConfigSchema).safeParse(input);
  return parsed.success ? parsed.data.data : null;
}

export function parseStoredActions(input: unknown): ActionDefinition[] | null {
  const parsed = envelopeSchema(z.array(actionSchema)).safeParse(input);
  return parsed.success ? parsed.data.data : null;
}

export function parseStoredSnapshot(input: unknown): GameSnapshot | null {
  const parsed = envelopeSchema(gameSnapshotSchema).safeParse(input);
  return parsed.success ? parsed.data.data : null;
}

export function parseStoredAsset(input: unknown): StoredAsset | null {
  const parsed = storedAssetSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
