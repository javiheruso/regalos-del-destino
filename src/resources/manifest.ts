/**
 * Typed media manifest contract.
 *
 * The manifest declares only files that actually exist and never drives game
 * behavior by filename. Factory action behavior/IDs live in the domain catalog;
 * the manifest supplies the resource refs and the comment lists.
 */
import { z } from 'zod';
import {
  createFactoryActions,
  FACTORY_ACTION_IDS,
  type ActionDefinition,
  type ActionType,
} from '../domain/actions';

export const manifestActionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['normal', 'repeat', 'lose']),
  order: z.number().int().nonnegative(),
  image: z.string().min(1).nullable(),
  audio: z.string().min(1).nullable(),
  specific: z.array(z.string().min(1)),
});

/**
 * Optional UI artwork. These refs are decorative backgrounds and brand marks;
 * game behavior never depends on them. Missing refs fall back to CSS-only art.
 */
export const manifestUiSchema = z.object({
  logo: z.string().min(1).nullable(),
  welcome: z.string().min(1).nullable(),
  stage: z.string().min(1).nullable(),
  finish: z.string().min(1).nullable(),
});

/**
 * Ambient music tracks. Each scene maps to an explicit ref; behavior is driven
 * by the scene, never by the filename.
 */
export const manifestMusicSchema = z.object({
  welcome: z.string().min(1).nullable(),
  background: z.string().min(1).nullable(),
  finish: z.string().min(1).nullable(),
});

/**
 * One-shot sound effects. `actions` maps a factory action id to its cue, so
 * custom actions without a mapping simply stay silent. `opening` is the
 * authorized attention cue fired once before the collective-opening narration.
 */
export const manifestSfxSchema = z.object({
  spin: z.string().min(1).nullable(),
  reveal: z.string().min(1).nullable(),
  opening: z.string().min(1).nullable().optional(),
  actions: z.record(z.string(), z.string().min(1)),
});

/** Optional phase narration refs (V2). */
export const manifestPhasesSchema = z.object({
  opening: z.string().min(1).nullable(),
});

/**
 * One-time final-stretch event narrations (V2 recta final). Each warning is
 * declared explicitly; missing refs are skipped without blocking play.
 */
export const manifestEventsSchema = z.object({
  lastRound: z.string().min(1).nullable(),
  lastTurn: z.string().min(1).nullable(),
  lastMinute: z.string().min(1).nullable(),
});

export const manifestSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  actions: z.array(manifestActionSchema),
  ui: manifestUiSchema.default({
    logo: null,
    welcome: null,
    stage: null,
    finish: null,
  }),
  music: manifestMusicSchema.default({
    welcome: null,
    background: null,
    finish: null,
  }),
  phases: manifestPhasesSchema.optional(),
  events: manifestEventsSchema.default({
    lastRound: null,
    lastTurn: null,
    lastMinute: null,
  }),
  finalStretch: z.array(z.string().min(1)).default([]),
  intro: z.string().min(1).nullable(),
  final: z.string().min(1).nullable(),
  spin: z.array(z.string().min(1)),
  wait: z.array(z.string().min(1)),
  sfx: manifestSfxSchema.default({
    spin: null,
    reveal: null,
    actions: {},
  }),
});

export type ManifestAction = z.infer<typeof manifestActionSchema>;
export type ManifestUi = z.infer<typeof manifestUiSchema>;
export type ManifestMusic = z.infer<typeof manifestMusicSchema>;
export type ManifestPhases = z.infer<typeof manifestPhasesSchema>;
export type ManifestEvents = z.infer<typeof manifestEventsSchema>;
export type ManifestSfx = z.infer<typeof manifestSfxSchema>;
export type MediaManifest = z.infer<typeof manifestSchema>;

export interface ManifestLoadResult {
  manifest: MediaManifest;
  error: string | null;
  warnings: string[];
}

/** A safe manifest used when loading fails: playable, with no audio and no images. */
export function createFallbackManifest(): MediaManifest {
  return {
    version: 2,
    actions: createFactoryActions().map((action) => ({
      id: action.id,
      name: action.name,
      type: action.type,
      order: action.order,
      image: null,
      audio: null,
      specific: [],
    })),
    intro: null,
    final: null,
    ui: { logo: null, welcome: null, stage: null, finish: null },
    music: { welcome: null, background: null, finish: null },
    phases: { opening: null },
    events: { lastRound: null, lastTurn: null, lastMinute: null },
    finalStretch: [],
    spin: [],
    wait: [],
    sfx: { spin: null, reveal: null, opening: null, actions: {} },
  };
}

/**
 * Warns when the manifest's factory declarations drift from the frozen catalog.
 * Behavior still follows the domain catalog; this is a diagnostic, not a rule.
 */
export function validateFactoryConsistency(
  manifest: MediaManifest,
): string[] {
  const warnings: string[] = [];
  const byId = new Map(manifest.actions.map((action) => [action.id, action]));
  for (const factoryId of FACTORY_ACTION_IDS) {
    const entry = byId.get(factoryId);
    if (!entry) {
      warnings.push(`El manifiesto no declara la acción de fábrica "${factoryId}".`);
      continue;
    }
    const factory = createFactoryActions().find((a) => a.id === factoryId);
    if (factory && entry.type !== factory.type) {
      warnings.push(`Tipo de "${factoryId}" en el manifiesto no coincide con la fábrica.`);
    }
    if (factory && entry.order !== factory.order) {
      warnings.push(`Orden de "${factoryId}" en el manifiesto no coincide con la fábrica.`);
    }
  }
  return warnings;
}

export function parseManifest(input: unknown): {
  manifest: MediaManifest;
  error: string | null;
  warnings: string[];
} {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      manifest: createFallbackManifest(),
      error: 'El manifiesto multimedia no es válido; se usarán los recursos de reserva.',
      warnings: [],
    };
  }
  return {
    manifest: parsed.data,
    error: null,
    warnings: validateFactoryConsistency(parsed.data),
  };
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function loadManifest(
  fetchImpl: FetchLike,
  baseUrl: string,
): Promise<ManifestLoadResult> {
  const url = `${baseUrl.replace(/\/?$/, '/')}media/manifest.json`;
  try {
    const response = await fetchImpl(url, { cache: 'no-cache' });
    if (!response.ok) {
      return {
        manifest: createFallbackManifest(),
        error: `No se pudo cargar el manifiesto multimedia (${response.status}).`,
        warnings: [],
      };
    }
    const json: unknown = await response.json();
    return parseManifest(json);
  } catch {
    return {
      manifest: createFallbackManifest(),
      error:
        'No se pudo cargar el manifiesto multimedia; se usarán los recursos de reserva.',
      warnings: [],
    };
  }
}

export interface ResolvedActionMedia {
  image: string | null;
  audio: string | null;
  specific: string[];
}

/** Local overrides win over the manifest; the manifest can be swapped alone. */
export function resolveActionMedia(
  action: ActionDefinition,
  manifest: MediaManifest,
): ResolvedActionMedia {
  const entry = manifest.actions.find((candidate) => candidate.id === action.id);
  return {
    image: action.image ?? entry?.image ?? null,
    audio: action.audio ?? entry?.audio ?? null,
    specific:
      action.specific.length > 0 ? action.specific : (entry?.specific ?? []),
  };
}

/**
 * Resolves a manifest ref against the Vite base URL so GitHub Pages sub-paths
 * keep working. `asset:` refs are resolved by the caller-provided map.
 */
export function resolveMediaUrl(
  baseUrl: string,
  ref: string | null,
  assetUrls: Record<string, string> = {},
): string | null {
  if (!ref) return null;
  if (ref.startsWith('asset:')) {
    return assetUrls[ref.slice('asset:'.length)] ?? null;
  }
  if (
    ref.startsWith('http://') ||
    ref.startsWith('https://') ||
    ref.startsWith('data:') ||
    ref.startsWith('blob:')
  ) {
    return ref;
  }
  const normalizedBase = baseUrl.replace(/\/?$/, '/');
  const normalizedRef = ref.replace(/^\/+/, '');
  return `${normalizedBase}media/${normalizedRef}`;
}

export function manifestActionType(entry: ManifestAction): ActionType {
  return entry.type;
}

export interface ResolvedUiMedia {
  logo: string | null;
  welcome: string | null;
  stage: string | null;
  finish: string | null;
}

/** Resolves the decorative UI artwork against the deploy base as well. */
export function resolveUiMedia(
  manifest: MediaManifest,
  baseUrl: string,
): ResolvedUiMedia {
  return {
    logo: resolveMediaUrl(baseUrl, manifest.ui.logo),
    welcome: resolveMediaUrl(baseUrl, manifest.ui.welcome),
    stage: resolveMediaUrl(baseUrl, manifest.ui.stage),
    finish: resolveMediaUrl(baseUrl, manifest.ui.finish),
  };
}
