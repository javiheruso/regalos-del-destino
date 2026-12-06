/** Pure action-editing operations used by the control panel. */

import {
  areActionWeightsValid,
  createFactoryActions,
  factoryEffect,
  factoryWeights,
  isEffectBearingFactory,
  normalizeActionWeights,
  segmentWeightTotal,
  type ActionDefinition,
  type ActionEffect,
  type ActionType,
  type ActionWeights,
  sortActions,
} from './actions';
import type { SessionConfig } from './session';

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
  weights?: ActionWeights;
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
    effect: factoryEffect(id),
    weights: factoryWeights(id),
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
  return actions.map((action) => {
    if (action.id !== id) return action;
    const next: ActionDefinition = { ...action, ...patch };
    // Keep edited weights inside the supported integer range so an out-of-range
    // value never reaches persistence or the draw.
    if (patch.weights) {
      next.weights = normalizeActionWeights(patch.weights);
    }
    // An effect-bearing factory action must stay `normal`; otherwise a `repeat`
    // or `lose` edit could orphan the deterministic turn-order effect.
    if (isEffectBearingFactory(action) && next.type !== 'normal') {
      next.type = 'normal';
    }
    return next;
  });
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

/** Spanish labels for the fixed engine effects (implementation, not media). */
export const EFFECT_LABELS: Record<ActionEffect, string> = {
  none: 'Narrativa',
  'reverse-direction': 'Invierte el sentido',
  'skip-next': 'Salta al siguiente',
  freeze: 'Congela',
  'break-shield': 'Rompe el escudo',
};

export interface ActionValidation {
  valid: boolean;
  errors: string[];
}

export function validateActionsForStart(
  actions: readonly ActionDefinition[],
  config?: SessionConfig,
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
  if (actions.some((action) => !areActionWeightsValid(action.weights))) {
    errors.push('Los pesos deben ser enteros entre 0 y 100.');
  }
  if (config?.phasesEnabled) {
    if (segmentWeightTotal(actions, 'discovery') <= 0) {
      errors.push('La fase de descubrimiento no tiene acciones con peso.');
    }
    if (segmentWeightTotal(actions, 'conquest') <= 0) {
      errors.push('La fase de conquista no tiene acciones con peso.');
    }
  }
  return { valid: errors.length === 0, errors };
}
