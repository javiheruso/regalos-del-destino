/** Pure action-editing operations used by the control panel. */

import {
  createFactoryActions,
  type ActionDefinition,
  type ActionType,
  sortActions,
} from './actions';

export interface CustomActionInput {
  name: string;
  description?: string;
  type?: ActionType;
  image?: string | null;
  audio?: string | null;
  specific?: string[];
}

export interface ActionPatch {
  name?: string;
  description?: string;
  type?: ActionType;
  active?: boolean;
  image?: string | null;
  audio?: string | null;
  specific?: string[];
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `custom-${crypto.randomUUID()}`;
  }
  return `custom-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

/** Reassigns contiguous order values after a structural change. */
export function normalizeOrders(
  actions: readonly ActionDefinition[],
): ActionDefinition[] {
  return sortActions(actions).map((action, index) => ({ ...action, order: index }));
}

export function createCustomAction(
  input: CustomActionInput,
  id: string = makeId(),
): ActionDefinition {
  return {
    id,
    name: input.name,
    description: input.description ?? '',
    type: input.type ?? 'normal',
    order: Number.MAX_SAFE_INTEGER,
    active: true,
    isFactory: false,
    image: input.image ?? null,
    audio: input.audio ?? null,
    specific: input.specific ?? [],
  };
}

export function addCustomAction(
  actions: readonly ActionDefinition[],
  input: CustomActionInput,
  id?: string,
): ActionDefinition[] {
  return normalizeOrders([...actions, createCustomAction(input, id)]);
}

export function updateAction(
  actions: readonly ActionDefinition[],
  id: string,
  patch: ActionPatch,
): ActionDefinition[] {
  return actions.map((action) =>
    action.id === id ? { ...action, ...patch } : action,
  );
}

/** Factory actions can be deactivated but not deleted (stable IDs). */
export function deleteAction(
  actions: readonly ActionDefinition[],
  id: string,
): ActionDefinition[] {
  return normalizeOrders(actions.filter((a) => a.id !== id || a.isFactory));
}

export function moveAction(
  actions: readonly ActionDefinition[],
  id: string,
  direction: -1 | 1,
): ActionDefinition[] {
  const ordered = sortActions(actions);
  const index = ordered.findIndex((action) => action.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ordered.length) {
    return ordered;
  }
  const reordered = [...ordered];
  const [item] = reordered.splice(index, 1);
  reordered.splice(target, 0, item);
  // Reassign order by position; re-sorting here would undo the swap.
  return reordered.map((action, position) => ({ ...action, order: position }));
}

/** Restoring defaults removes every factory override and custom action. */
export function restoreFactoryDefaults(): ActionDefinition[] {
  return createFactoryActions();
}

export interface ActionValidation {
  valid: boolean;
  errors: string[];
}

export function validateActionsForStart(
  actions: readonly ActionDefinition[],
): ActionValidation {
  const errors: string[] = [];
  const active = actions.filter((action) => action.active);
  if (active.length === 0) {
    errors.push('Debe haber al menos una acción activa para empezar.');
  }
  // Only active actions participate in the draw, so an inactive draft with an
  // empty name must not block starting the game.
  if (active.some((action) => action.name.trim().length === 0)) {
    errors.push('Las acciones activas necesitan un nombre.');
  }
  return { valid: errors.length === 0, errors };
}
