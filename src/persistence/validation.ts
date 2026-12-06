/**
 * Runtime validation and versioning for IndexedDB records.
 *
 * The current schema writes `{ version: 3, data }` envelopes. Version 1 records
 * migrate with conservative defaults: phases stay disabled and the ten new
 * factory actions are appended inactive, so a saved game does not silently
 * change its draw behavior. Version 2 snapshots still carry per-player counts;
 * they migrate to positional turn order by dropping those counts and deriving
 * the round from the configured players and resolved slots. Corrupt/unknown
 * records fall back to `null` so the app never feeds partially migrated data to
 * the engine.
 */
import { z } from 'zod';
import {
  createFactoryActions,
  factoryEffect,
  factoryWeights,
  INTERCAMBIA_OTROS_LEGACY_NAME,
  MAX_ACTION_WEIGHT,
  MIN_ACTION_WEIGHT,
  normalizeActionWeights,
  ORIGINAL_FACTORY_ACTION_IDS,
  sortActions,
  type ActionDefinition,
} from '../domain/actions';
import {
  MAX_FREEZE_TURNS,
  MIGRATED_V1_CONFIG_DEFAULTS,
  MIN_FREEZE_TURNS,
  type SessionConfig,
} from '../domain/session';
import { createFinalStretchWarnings } from '../domain/finalStretch';
import { displayRound, totalSlots } from '../domain/turnOrder';
import type { GameState } from '../engine/types';
import type { GameSnapshot, StoredAsset } from './types';

export const STORAGE_SCHEMA_VERSION = 3;

export interface StoredEnvelope<T> {
  version: number;
  data: T;
}

/** Wraps a record with the current schema version. */
export function wrapStored<T>(data: T): StoredEnvelope<T> {
  return { version: STORAGE_SCHEMA_VERSION, data };
}

const actionTypeSchema = z.enum(['normal', 'repeat', 'lose']);
const actionEffectSchema = z.enum([
  'none',
  'reverse-direction',
  'skip-next',
  'freeze',
  'break-shield',
]);
const completionModeSchema = z.enum(['rounds', 'time', 'first']);
const segmentSchema = z.enum(['discovery', 'conquest']);
const directionSchema = z.union([z.literal(1), z.literal(-1)]);
const finalStretchWarningsSchema = z
  .object({
    lastRound: z.boolean(),
    lastTurn: z.boolean(),
    lastMinute: z.boolean(),
  })
  // Older v2 snapshots predate the final stretch; they restore as "not
  // delivered" instead of being discarded.
  .default(createFinalStretchWarnings());
const phaseSchema = z.enum([
  'welcome',
  'intro',
  'awaiting-spin',
  'spinning',
  'narrating-main',
  'executing-action',
  'collective-opening',
  'spin-again',
  'finished',
]);

const commentTogglesSchema = z.object({
  spin: z.boolean(),
  specific: z.boolean(),
  generic: z.boolean(),
});

/* ------------------------------------------------------------------ */
/* V1 schemas (read-only, used by the migration)                       */
/* ------------------------------------------------------------------ */

const sessionConfigV1Schema = z.object({
  players: z.number().int().min(2),
  rounds: z.number().int().min(1),
  durationMinutes: z.number().positive(),
  completionMode: completionModeSchema,
  spinDurationMs: z.number().positive(),
  specificDelayMs: z.number().min(0),
  genericDelayMs: z.number().min(0),
  comments: commentTogglesSchema,
  voiceVolume: z.number().min(0).max(1),
  // Defaulted so settings and snapshots written before ambient music existed
  // keep loading with the approved music level instead of being discarded.
  musicVolume: z.number().min(0).max(1).default(0.25),
  sfxVolume: z.number().min(0).max(1),
});

const actionV1Schema = z.object({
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

const gameResultV1Schema = z.object({
  actionId: z.string().min(1),
  actionName: z.string(),
  actionType: actionTypeSchema,
  image: z.string().nullable(),
  audio: z.string().nullable(),
  specific: z.array(z.string()),
  turnToken: z.number().int().min(0),
});

const gameStateV1Schema = z.object({
  phase: phaseSchema,
  config: sessionConfigV1Schema,
  actions: z.array(actionV1Schema),
  round: z.number().int().min(1),
  player: z.number().int().min(1),
  confirmedTurns: z.number().int().min(0),
  elapsedActiveMs: z.number().min(0),
  result: gameResultV1Schema.nullable(),
  pendingEnd: z.boolean(),
  paused: z.boolean(),
  audioBlocked: z.boolean(),
  turnToken: z.number().int().min(0),
  error: z.string().nullable(),
});

/* ------------------------------------------------------------------ */
/* V2 schemas                                                          */
/* ------------------------------------------------------------------ */

export const sessionConfigSchema = sessionConfigV1Schema.extend({
  phasesEnabled: z.boolean(),
  freezeTurns: z.number().int().min(MIN_FREEZE_TURNS).max(MAX_FREEZE_TURNS),
});

/** Strict shape of a persisted weight pair. */
const actionWeightsSchema = z.object({
  discovery: z
    .number()
    .int()
    .min(MIN_ACTION_WEIGHT)
    .max(MAX_ACTION_WEIGHT),
  conquest: z
    .number()
    .int()
    .min(MIN_ACTION_WEIGHT)
    .max(MAX_ACTION_WEIGHT),
});

/**
 * Stored weights are normalized before the strict check so a record written
 * while the bounds were unenforced keeps its custom actions instead of being
 * discarded. The pipe still guarantees the parsed output is valid.
 */
const storedActionWeightsSchema = z
  .object({
    discovery: z.number(),
    conquest: z.number(),
  })
  .transform(normalizeActionWeights)
  .pipe(actionWeightsSchema);

export const actionSchema = actionV1Schema.extend({
  effect: actionEffectSchema,
  weights: storedActionWeightsSchema,
});

const gameResultSchema = gameResultV1Schema.extend({
  actionEffect: actionEffectSchema,
});

function addIssue(ctx: z.RefinementCtx, message: string): void {
  ctx.addIssue({ code: 'custom', message });
}

const gameStateBaseFields = {
  phase: phaseSchema,
  config: sessionConfigSchema,
  actions: z.array(actionSchema),
  round: z.number().int().min(1),
  player: z.number().int().min(1),
  confirmedTurns: z.number().int().min(0),
  direction: directionSchema,
  activeFreeze: z
    .object({ remaining: z.number().int().min(1) })
    .nullable(),
  segment: segmentSchema,
  pendingSegment: segmentSchema.nullable(),
  openingDone: z.boolean(),
  openingRestored: z.boolean(),
  finalStretchWarnings: finalStretchWarningsSchema,
  elapsedActiveMs: z.number().min(0),
  result: gameResultSchema.nullable(),
  pendingEnd: z.boolean(),
  paused: z.boolean(),
  audioBlocked: z.boolean(),
  turnToken: z.number().int().min(0),
  error: z.string().nullable(),
};

function legacySumCounts(counts: readonly number[]): number {
  return counts.reduce((sum, value) => sum + Math.max(0, value), 0);
}

/** Round formula used before positional turn order was introduced. */
function legacyDisplayRound(counts: readonly number[], rounds: number): number {
  if (counts.length === 0) return 1;
  const minimum = Math.min(...counts);
  return Math.min(Math.max(1, rounds), Math.max(1, 1 + minimum));
}

/** Version 2 snapshots still carried per-player resolved counts. */
const gameStateV2Schema = z
  .object({
    ...gameStateBaseFields,
    confirmedByPlayer: z.array(z.number().int().min(0)),
  })
  .superRefine((state, ctx) => {
    const { config, confirmedByPlayer } = state;
    if (confirmedByPlayer.length !== config.players) {
      addIssue(
        ctx,
        'Los turnos por jugador no coinciden con el número de jugadores.',
      );
      return;
    }
    if (config.completionMode !== 'time') {
      if (confirmedByPlayer.some((count) => count > config.rounds)) {
        addIssue(ctx, 'Un jugador supera el número de rondas configurado.');
      }
    }
    if (state.confirmedTurns !== legacySumCounts(confirmedByPlayer)) {
      addIssue(ctx, 'El total de turnos confirmados no coincide.');
    }
    const expectedRound = legacyDisplayRound(confirmedByPlayer, config.rounds);
    if (state.round !== expectedRound) {
      addIssue(ctx, 'La ronda guardada no coincide con los turnos confirmados.');
    }
    if (state.activeFreeze && state.activeFreeze.remaining > config.freezeTurns) {
      addIssue(ctx, 'La congelación guardada supera su duración configurada.');
    }
    if (state.segment === 'conquest' && state.pendingSegment === 'conquest') {
      addIssue(ctx, 'La transición de fase guardada es incoherente.');
    }
    if (state.pendingSegment !== null && state.openingDone) {
      addIssue(ctx, 'Hay una transición pendiente con la apertura ya completada.');
    }
  });

/** Current positional model: no per-player quotas or counts. */
export const gameStateSchema = z
  .object(gameStateBaseFields)
  .superRefine((state, ctx) => {
    const { config, confirmedTurns, player } = state;
    if (player > config.players) {
      addIssue(ctx, 'El jugador guardado supera el número de jugadores.');
    }
    if (
      config.completionMode !== 'time' &&
      confirmedTurns > totalSlots(config.players, config.rounds)
    ) {
      addIssue(ctx, 'El total de turnos supera los slots configurados.');
    }
    const expectedRound = displayRound(
      confirmedTurns,
      config.players,
      config.rounds,
    );
    if (state.round !== expectedRound) {
      addIssue(ctx, 'La ronda guardada no coincide con los turnos confirmados.');
    }
    if (state.activeFreeze && state.activeFreeze.remaining > config.freezeTurns) {
      addIssue(ctx, 'La congelación guardada supera su duración configurada.');
    }
    if (state.segment === 'conquest' && state.pendingSegment === 'conquest') {
      addIssue(ctx, 'La transición de fase guardada es incoherente.');
    }
    if (state.pendingSegment !== null && state.openingDone) {
      addIssue(ctx, 'Hay una transición pendiente con la apertura ya completada.');
    }
  });

const cursorMapSchema = z.record(z.string(), z.number());

const gameSnapshotV2Schema = z.object({
  state: gameStateV2Schema,
  cursors: cursorMapSchema,
  savedAt: z.number(),
});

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

/* ------------------------------------------------------------------ */
/* Migration helpers                                                   */
/* ------------------------------------------------------------------ */

function clampPlayer(player: number, players: number): number {
  const size = Math.max(1, Math.trunc(players));
  return Math.min(size, Math.max(1, Math.trunc(player)));
}

function boundedTurns(
  confirmedTurns: number,
  config: SessionConfig,
): number {
  const turns = Math.max(0, Math.trunc(confirmedTurns));
  if (config.completionMode === 'time') return turns;
  return Math.min(totalSlots(config.players, config.rounds), turns);
}

type ConfigV1 = z.infer<typeof sessionConfigV1Schema>;
type ActionV1 = z.infer<typeof actionV1Schema>;

function migrateConfigV1ToV2(config: ConfigV1): SessionConfig {
  return { ...config, ...MIGRATED_V1_CONFIG_DEFAULTS };
}

function migrateActionV1ToV2(action: ActionV1): ActionDefinition {
  const effect = factoryEffect(action.id);
  const weights = factoryWeights(action.id);
  const isIntercambia = action.id === 'intercambia-otros';
  const name =
    isIntercambia &&
    (action.name === INTERCAMBIA_OTROS_LEGACY_NAME || action.name.trim() === '')
      ? 'Venganza'
      : action.name;
  // An effect-bearing factory action must stay `normal` so the effect cannot be
  // orphaned by a legacy `repeat`/`lose` edit.
  const type = effect === 'none' ? action.type : 'normal';
  return { ...action, name, type, effect, weights };
}

export function migrateActionsV1ToV2(
  actions: readonly ActionV1[],
): ActionDefinition[] {
  const migrated = actions.map(migrateActionV1ToV2);
  const existing = new Set(migrated.map((action) => action.id));
  let nextOrder = migrated.reduce((max, action) => Math.max(max, action.order), -1) + 1;
  const appended = createFactoryActions()
    .filter((factory) => !existing.has(factory.id))
    .map((factory) => ({ ...factory, order: nextOrder++, active: false }));
  return sortActions([...migrated, ...appended]);
}

/**
 * Seeds the factory catalog for a V1 user who had settings but never saved an
 * actions record. The ten new V2 actions are appended inactive so the uniform
 * draw pool stays at the original ten (accepted decision A8).
 */
export function seedFactoryActionsForMigratedV1(): ActionDefinition[] {
  const originals = new Set<string>(ORIGINAL_FACTORY_ACTION_IDS);
  return createFactoryActions().map((action) =>
    originals.has(action.id) ? action : { ...action, active: false },
  );
}

function migrateSnapshotV1ToCurrent(snapshot: GameSnapshot): GameSnapshot {
  const v1State = snapshot.state;
  const config = migrateConfigV1ToV2(v1State.config);
  // A frozen V1 match keeps its ten actions; new factory actions are not
  // injected mid-game. Effect/weight fields are added for the current schema.
  const actions = v1State.actions.map(migrateActionV1ToV2);
  const result = v1State.result
    ? {
        ...v1State.result,
        actionEffect: factoryEffect(v1State.result.actionId),
      }
    : null;
  const confirmedTurns = boundedTurns(v1State.confirmedTurns, config);
  const state: GameState = {
    ...v1State,
    config,
    actions,
    result,
    segment: 'discovery',
    pendingSegment: null,
    openingDone: true,
    openingRestored: false,
    finalStretchWarnings: createFinalStretchWarnings(),
    direction: 1,
    player: clampPlayer(v1State.player, config.players),
    confirmedTurns,
    round: displayRound(confirmedTurns, config.players, config.rounds),
    activeFreeze: null,
  };
  return { ...snapshot, state };
}

type SnapshotV2 = z.infer<typeof gameSnapshotV2Schema>;

/**
 * Drops the legacy per-player counts and recomputes the round with positional
 * turn order. The resolved-slot total is preserved, so an in-progress match
 * continues from the same effective progress.
 */
function migrateSnapshotV2ToCurrent(snapshot: SnapshotV2): GameSnapshot {
  const { confirmedByPlayer: _counts, ...rest } = snapshot.state;
  const config = rest.config;
  const confirmedTurns = boundedTurns(rest.confirmedTurns, config);
  return {
    cursors: snapshot.cursors,
    savedAt: snapshot.savedAt,
    state: {
      ...rest,
      player: clampPlayer(rest.player, config.players),
      confirmedTurns,
      round: displayRound(confirmedTurns, config.players, config.rounds),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Parsers                                                             */
/* ------------------------------------------------------------------ */

function readEnvelope(input: unknown): { version: number; data: unknown } | null {
  const envelope = z
    .object({ version: z.number().int(), data: z.unknown() })
    .safeParse(input);
  return envelope.success ? envelope.data : null;
}

export interface SettingsParseResult {
  config: SessionConfig | null;
  migratedFromV1: boolean;
}

export function parseStoredSettingsDetailed(input: unknown): SettingsParseResult {
  const envelope = readEnvelope(input);
  if (!envelope) return { config: null, migratedFromV1: false };

  if (envelope.version === 1) {
    const parsed = sessionConfigV1Schema.safeParse(envelope.data);
    if (!parsed.success) return { config: null, migratedFromV1: false };
    return { config: migrateConfigV1ToV2(parsed.data), migratedFromV1: true };
  }
  if (envelope.version === 2 || envelope.version === STORAGE_SCHEMA_VERSION) {
    const parsed = sessionConfigSchema.safeParse(envelope.data);
    if (!parsed.success) return { config: null, migratedFromV1: false };
    return { config: parsed.data, migratedFromV1: false };
  }
  return { config: null, migratedFromV1: false };
}

export function parseStoredSettings(input: unknown): SessionConfig | null {
  return parseStoredSettingsDetailed(input).config;
}

export function parseStoredActions(input: unknown): ActionDefinition[] | null {
  const envelope = readEnvelope(input);
  if (!envelope) return null;

  if (envelope.version === 1) {
    const parsed = z.array(actionV1Schema).safeParse(envelope.data);
    if (!parsed.success) return null;
    return migrateActionsV1ToV2(parsed.data);
  }
  if (envelope.version === 2 || envelope.version === STORAGE_SCHEMA_VERSION) {
    const parsed = z.array(actionSchema).safeParse(envelope.data);
    if (!parsed.success) return null;
    return parsed.data;
  }
  return null;
}

export function parseStoredSnapshot(input: unknown): GameSnapshot | null {
  const envelope = readEnvelope(input);
  if (!envelope) return null;

  if (envelope.version === 1) {
    const parsed = z
      .object({
        state: gameStateV1Schema,
        cursors: cursorMapSchema,
        savedAt: z.number(),
      })
      .safeParse(envelope.data);
    if (!parsed.success) return null;
    return migrateSnapshotV1ToCurrent(parsed.data as unknown as GameSnapshot);
  }
  if (envelope.version === 2) {
    const parsed = gameSnapshotV2Schema.safeParse(envelope.data);
    if (!parsed.success) return null;
    return migrateSnapshotV2ToCurrent(parsed.data);
  }
  if (envelope.version === STORAGE_SCHEMA_VERSION) {
    const parsed = gameSnapshotSchema.safeParse(envelope.data);
    if (!parsed.success) return null;
    return parsed.data;
  }
  return null;
}

export function parseStoredAsset(input: unknown): StoredAsset | null {
  const parsed = storedAssetSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
