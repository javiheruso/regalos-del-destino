/**
 * Pure action catalog and selection rules.
 *
 * Factory action IDs are frozen: behavior must never depend on the editable
 * name or on the position of an action in the list. V2 adds an explicit
 * `effect` (turn-order rules) and per-segment `weights` on top of the stable
 * `type` (normal/repeat/lose). Behavior follows `type` and `effect` only.
 */

export type ActionType = 'normal' | 'repeat' | 'lose';

/**
 * Deterministic turn-order effect. V2 keeps the six physical-only actions as
 * `none`: the organizer resolves them and the engine only accounts turns.
 */
export type ActionEffect =
  | 'none'
  | 'reverse-direction'
  | 'skip-next'
  | 'freeze'
  | 'break-shield';

export interface ActionWeights {
  discovery: number;
  conquest: number;
}

/** Inclusive bounds for a per-segment draw weight. */
export const MIN_ACTION_WEIGHT = 0;
export const MAX_ACTION_WEIGHT = 100;

/** Rounds and clamps a weight into the supported integer range. */
export function normalizeWeight(value: number): number {
  if (!Number.isFinite(value)) return MIN_ACTION_WEIGHT;
  return Math.min(MAX_ACTION_WEIGHT, Math.max(MIN_ACTION_WEIGHT, Math.round(value)));
}

export function normalizeActionWeights(weights: ActionWeights): ActionWeights {
  return {
    discovery: normalizeWeight(weights.discovery),
    conquest: normalizeWeight(weights.conquest),
  };
}

export function areActionWeightsValid(weights: ActionWeights): boolean {
  return [weights.discovery, weights.conquest].every(
    (value) =>
      Number.isInteger(value) &&
      value >= MIN_ACTION_WEIGHT &&
      value <= MAX_ACTION_WEIGHT,
  );
}

export interface ActionDefinition {
  /** Stable identifier. Factory IDs never change. */
  id: string;
  /** Editable display name (Spanish UI copy). */
  name: string;
  /** Optional description / long narration text. */
  description: string;
  type: ActionType;
  /** Explicit turn-order effect; factory-fixed, custom defaults to `none`. */
  effect: ActionEffect;
  /** Per-segment draw weight (relative, normalized over eligible actions). */
  weights: ActionWeights;
  /** Display/sort order; lower comes first. */
  order: number;
  active: boolean;
  isFactory: boolean;
  /** Media manifest ref or `asset:<id>`; null means "visual fallback". */
  image: string | null;
  /** Main narration ref or `asset:<id>`; null means "continue without audio". */
  audio: string | null;
  /** Specific comment refs for this action. */
  specific: string[];
}

/** The original V1 factory IDs, kept frozen and in their original order. */
export const ORIGINAL_FACTORY_ACTION_IDS = [
  'cambia-regalo',
  'todos-derecha',
  'todos-izquierda',
  'abre-regalo',
  'roba-abierto',
  'roba-cerrado',
  'bloquea-regalo',
  'intercambia-otros',
  'vuelve-girar',
  'pierdes-turno',
] as const;

/** The ten V2 factory IDs appended after the originals (orders 10-19). */
export const V2_FACTORY_ACTION_IDS = [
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
] as const;

export const FACTORY_ACTION_IDS = [
  ...ORIGINAL_FACTORY_ACTION_IDS,
  ...V2_FACTORY_ACTION_IDS,
] as const;

export type FactoryActionId = (typeof FACTORY_ACTION_IDS)[number];

interface FactorySeed {
  id: FactoryActionId;
  name: string;
  description: string;
  type: ActionType;
  effect: ActionEffect;
  weights: ActionWeights;
}

const FACTORY_SEEDS: readonly FactorySeed[] = [
  {
    id: 'cambia-regalo',
    name: 'Cambia tu regalo',
    description:
      'Elige a la persona que quieras e intercambia tu regalo por el suyo.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 10, conquest: 7 },
  },
  {
    id: 'todos-derecha',
    name: 'Todos a la derecha',
    description:
      'Cada jugador pasa su regalo a la persona que tenga a su derecha.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 6, conquest: 4 },
  },
  {
    id: 'todos-izquierda',
    name: 'Todos a la izquierda',
    description:
      'Cada jugador pasa su regalo a la persona que tenga a su izquierda.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 6, conquest: 4 },
  },
  {
    id: 'abre-regalo',
    name: 'Abre tu regalo',
    description: 'Descubre lo que tienes entre manos.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 15, conquest: 0 },
  },
  {
    id: 'roba-abierto',
    name: 'Roba un regalo abierto',
    description:
      'Elige uno de los regalos ya descubiertos e intercámbialo por el tuyo.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 6, conquest: 12 },
  },
  {
    id: 'roba-cerrado',
    name: 'Roba un regalo cerrado',
    description:
      'Elige un regalo que siga envuelto e intercámbialo por el tuyo.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 6, conquest: 0 },
  },
  {
    id: 'bloquea-regalo',
    name: 'Bloquea tu regalo',
    description:
      'Coloca el tótem delante de ti: tu regalo no se puede mover ni robar.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 4, conquest: 6 },
  },
  {
    id: 'intercambia-otros',
    name: 'Venganza',
    description:
      'Elige a otras dos personas y haz que intercambien sus regalos.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 4, conquest: 7 },
  },
  {
    id: 'vuelve-girar',
    name: 'Vuelve a girar',
    description: 'La suerte te concede otra oportunidad.',
    type: 'repeat',
    effect: 'none',
    weights: { discovery: 5, conquest: 4 },
  },
  {
    id: 'pierdes-turno',
    name: 'Pierdes turno',
    description:
      'Esta vez no hay escapatoria. Pasa el turno al siguiente jugador.',
    type: 'lose',
    effect: 'none',
    weights: { discovery: 2, conquest: 2 },
  },
  {
    id: 'cambio-sentido',
    name: 'Cambio de sentido',
    description: 'Se invierte el sentido de los siguientes turnos.',
    type: 'normal',
    effect: 'reverse-direction',
    weights: { discovery: 3, conquest: 5 },
  },
  {
    id: 'salta-siguiente',
    name: 'Salta al siguiente',
    description: 'El siguiente jugador pierde su turno.',
    type: 'normal',
    effect: 'skip-next',
    weights: { discovery: 3, conquest: 5 },
  },
  {
    id: 'duelo',
    name: 'Duelo',
    description:
      'Dos jugadores se retan; quien gane decide qué regalo se queda.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 7, conquest: 9 },
  },
  {
    id: 'triple-cambio',
    name: 'Triple cambio',
    description: 'Tres regalos rotan entre sus dueños.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 5, conquest: 7 },
  },
  {
    id: 'publico-decide',
    name: 'El público decide',
    description:
      'El público elige con quién se intercambia el regalo del jugador.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 5, conquest: 6 },
  },
  {
    id: 'terremoto',
    name: 'Terremoto',
    description: 'Los regalos cambian de sitio entre los jugadores.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 5, conquest: 5 },
  },
  {
    id: 'congelado',
    name: 'Congelado',
    description:
      'Un regalo queda congelado durante varios turnos efectivos.',
    type: 'normal',
    effect: 'freeze',
    weights: { discovery: 3, conquest: 5 },
  },
  {
    id: 'rompe-escudo',
    name: 'Rompe el escudo',
    description: 'Permite romper la congelación de un regalo.',
    type: 'normal',
    effect: 'break-shield',
    weights: { discovery: 1, conquest: 4 },
  },
  {
    id: 'poder-decidir',
    name: 'El poder de decidir',
    description: 'El jugador elige quién intercambia y con quién.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 2, conquest: 4 },
  },
  {
    id: 'efecto-domino',
    name: 'Efecto dominó',
    description: 'Un intercambio encadena un segundo intercambio.',
    type: 'normal',
    effect: 'none',
    weights: { discovery: 2, conquest: 4 },
  },
];

/** Old default name of `intercambia-otros`, used by the rename migration. */
export const INTERCAMBIA_OTROS_LEGACY_NAME =
  'Intercambia los regalos de otras dos personas';

/** Returns a fresh copy of the factory catalog (safe to mutate). */
export function createFactoryActions(): ActionDefinition[] {
  return FACTORY_SEEDS.map((seed, index) => ({
    id: seed.id,
    name: seed.name,
    description: seed.description,
    type: seed.type,
    effect: seed.effect,
    weights: { ...seed.weights },
    order: index,
    active: true,
    isFactory: true,
    image: null,
    audio: null,
    specific: [],
  }));
}

export function isFactoryActionId(id: string): id is FactoryActionId {
  return (FACTORY_ACTION_IDS as readonly string[]).includes(id);
}

/** The fixed effect of a factory action ID, or `none` for custom actions. */
export function factoryEffect(id: string): ActionEffect {
  const seed = FACTORY_SEEDS.find((candidate) => candidate.id === id);
  return seed?.effect ?? 'none';
}

/** The fixed V2 weights of a factory action ID, or 1/1 for custom actions. */
export function factoryWeights(id: string): ActionWeights {
  const seed = FACTORY_SEEDS.find((candidate) => candidate.id === id);
  return seed ? { ...seed.weights } : { discovery: 1, conquest: 1 };
}

/** True when the action's effect is fixed and its `type` must stay `normal`. */
export function isEffectBearingFactory(action: ActionDefinition): boolean {
  return action.isFactory && action.effect !== 'none';
}

export function sortActions(actions: readonly ActionDefinition[]): ActionDefinition[] {
  return [...actions].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id);
  });
}

export function activeActions(
  actions: readonly ActionDefinition[],
): ActionDefinition[] {
  return sortActions(actions).filter((action) => action.active);
}

/**
 * Eligible actions for one segment: active actions with a positive weight.
 * Used both by the weighted draw and by the roller, so the preselected result
 * always appears in the strip.
 */
export function eligibleActions(
  actions: readonly ActionDefinition[],
  segment: 'discovery' | 'conquest',
): ActionDefinition[] {
  return activeActions(actions).filter(
    (action) => action.weights[segment] > 0,
  );
}

/**
 * Picks one active action using a uniform random value in [0, 1).
 * Preserves V1 behavior when phases are disabled.
 */
export function pickAction(
  actions: readonly ActionDefinition[],
  random: number,
): ActionDefinition | null {
  const candidates = activeActions(actions);
  if (candidates.length === 0) return null;
  const clamped = Math.min(0.999999999, Math.max(0, random));
  const index = Math.floor(clamped * candidates.length);
  return candidates[index] ?? candidates[candidates.length - 1];
}

/**
 * Picks one active action from a segment using the configured relative weights.
 * The injected random value keeps the engine deterministic in tests.
 */
export function pickWeightedAction(
  actions: readonly ActionDefinition[],
  segment: 'discovery' | 'conquest',
  random: number,
): ActionDefinition | null {
  const candidates = eligibleActions(actions, segment);
  const total = candidates.reduce(
    (sum, action) => sum + action.weights[segment],
    0,
  );
  if (candidates.length === 0 || total <= 0) return null;
  const target = Math.min(0.999999999, Math.max(0, random)) * total;
  let cumulative = 0;
  for (const action of candidates) {
    cumulative += action.weights[segment];
    if (target < cumulative) return action;
  }
  return candidates[candidates.length - 1] ?? null;
}

/** Returns the total weight of the active actions in a segment. */
export function segmentWeightTotal(
  actions: readonly ActionDefinition[],
  segment: 'discovery' | 'conquest',
): number {
  return activeActions(actions).reduce(
    (sum, action) => sum + Math.max(0, action.weights[segment]),
    0,
  );
}

export function hasActiveAction(actions: readonly ActionDefinition[]): boolean {
  return actions.some((action) => action.active);
}

export function findAction(
  actions: readonly ActionDefinition[],
  id: string,
): ActionDefinition | undefined {
  return actions.find((action) => action.id === id);
}
