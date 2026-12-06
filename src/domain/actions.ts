/**
 * Pure action catalog and selection rules.
 *
 * Factory action IDs are frozen: behavior must never depend on the editable
 * name or on the position of an action in the list.
 */

export type ActionType = 'normal' | 'repeat' | 'lose';

export interface ActionDefinition {
  /** Stable identifier. Factory IDs never change. */
  id: string;
  /** Editable display name (Spanish UI copy). */
  name: string;
  /** Optional description / long narration text. */
  description: string;
  type: ActionType;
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

export const FACTORY_ACTION_IDS = [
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

export type FactoryActionId = (typeof FACTORY_ACTION_IDS)[number];

interface FactorySeed {
  id: FactoryActionId;
  name: string;
  description: string;
  type: ActionType;
}

const FACTORY_SEEDS: readonly FactorySeed[] = [
  {
    id: 'cambia-regalo',
    name: 'Cambia tu regalo',
    description:
      'Elige a la persona que quieras e intercambia tu regalo por el suyo.',
    type: 'normal',
  },
  {
    id: 'todos-derecha',
    name: 'Todos a la derecha',
    description:
      'Cada jugador pasa su regalo a la persona que tenga a su derecha.',
    type: 'normal',
  },
  {
    id: 'todos-izquierda',
    name: 'Todos a la izquierda',
    description:
      'Cada jugador pasa su regalo a la persona que tenga a su izquierda.',
    type: 'normal',
  },
  {
    id: 'abre-regalo',
    name: 'Abre tu regalo',
    description: 'Descubre lo que tienes entre manos.',
    type: 'normal',
  },
  {
    id: 'roba-abierto',
    name: 'Roba un regalo abierto',
    description:
      'Elige uno de los regalos ya descubiertos e intercámbialo por el tuyo.',
    type: 'normal',
  },
  {
    id: 'roba-cerrado',
    name: 'Roba un regalo cerrado',
    description:
      'Elige un regalo que siga envuelto e intercámbialo por el tuyo.',
    type: 'normal',
  },
  {
    id: 'bloquea-regalo',
    name: 'Bloquea tu regalo',
    description:
      'Coloca el tótem delante de ti: tu regalo no se puede mover ni robar.',
    type: 'normal',
  },
  {
    id: 'intercambia-otros',
    name: 'Intercambia los regalos de otras dos personas',
    description: 'Elige a otras dos personas y haz que intercambien sus regalos.',
    type: 'normal',
  },
  {
    id: 'vuelve-girar',
    name: 'Vuelve a girar',
    description: 'La suerte te concede otra oportunidad.',
    type: 'repeat',
  },
  {
    id: 'pierdes-turno',
    name: 'Pierdes turno',
    description: 'Esta vez no hay escapatoria. Pasa el turno al siguiente jugador.',
    type: 'lose',
  },
];

/** Returns a fresh copy of the factory catalog (safe to mutate). */
export function createFactoryActions(): ActionDefinition[] {
  return FACTORY_SEEDS.map((seed, index) => ({
    id: seed.id,
    name: seed.name,
    description: seed.description,
    type: seed.type,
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
 * Picks one active action using a uniform random value in [0, 1).
 * The random source is injected so the engine stays deterministic in tests.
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

export function hasActiveAction(actions: readonly ActionDefinition[]): boolean {
  return actions.some((action) => action.active);
}

export function findAction(
  actions: readonly ActionDefinition[],
  id: string,
): ActionDefinition | undefined {
  return actions.find((action) => action.id === id);
}
