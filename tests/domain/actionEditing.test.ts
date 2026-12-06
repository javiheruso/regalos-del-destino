import { describe, expect, it } from 'vitest';
import {
  addCustomAction,
  createCustomAction,
  deleteAction,
  moveAction,
  normalizeOrders,
  restoreFactoryDefaults,
  updateAction,
  validateActionsForStart,
} from '../../src/domain/actionEditing';
import { createFactoryActions, FACTORY_ACTION_IDS } from '../../src/domain/actions';
import { DEFAULT_CONFIG, type SessionConfig } from '../../src/domain/session';

function config(patch: Partial<SessionConfig> = {}): SessionConfig {
  return { ...DEFAULT_CONFIG, ...patch };
}

describe('action editing', () => {
  it('creates custom actions as normal narrative actions with 1/1 weights', () => {
    const action = createCustomAction({ name: 'Mi acción' }, 'custom-1');
    expect(action.type).toBe('normal');
    expect(action.effect).toBe('none');
    expect(action.weights).toEqual({ discovery: 1, conquest: 1 });
    expect(action.active).toBe(true);
    expect(action.isFactory).toBe(false);
    expect(action.order).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('adds and normalizes order values', () => {
    const actions = addCustomAction(
      createFactoryActions(),
      { name: 'Mi acción' },
      'custom-1',
    );
    expect(actions).toHaveLength(21);
    expect(actions.at(-1)?.id).toBe('custom-1');
    expect(actions.map((a) => a.order)).toEqual(
      Array.from({ length: 21 }, (_, i) => i),
    );
  });

  it('reorders with moveAction and keeps contiguous order', () => {
    const actions = moveAction(createFactoryActions(), 'pierdes-turno', -1);
    const ids = actions.map((action) => action.id);
    expect(ids.indexOf('pierdes-turno')).toBe(ids.indexOf('vuelve-girar') - 1);
    expect(actions.map((a) => a.order)).toEqual(
      Array.from({ length: 20 }, (_, i) => i),
    );
  });

  it('deletes custom actions but protects factory actions', () => {
    const withCustom = addCustomAction(
      createFactoryActions(),
      { name: 'Temporal' },
      'custom-1',
    );
    const afterCustom = deleteAction(withCustom, 'custom-1');
    expect(afterCustom.some((a) => a.id === 'custom-1')).toBe(false);
    const afterFactory = deleteAction(afterCustom, 'cambia-regalo');
    expect(afterFactory.some((a) => a.id === 'cambia-regalo')).toBe(true);
  });

  it('updates only the targeted action', () => {
    const actions = updateAction(createFactoryActions(), 'abre-regalo', {
      active: false,
      name: 'Ábrelo ya',
    });
    const target = actions.find((a) => a.id === 'abre-regalo');
    expect(target?.active).toBe(false);
    expect(target?.name).toBe('Ábrelo ya');
    expect(actions.find((a) => a.id === 'cambia-regalo')?.name).toBe(
      'Cambia tu regalo',
    );
  });

  it('edits weights without touching the fixed effect', () => {
    const actions = updateAction(createFactoryActions(), 'duelo', {
      weights: { discovery: 1, conquest: 2 },
    });
    const target = actions.find((a) => a.id === 'duelo');
    expect(target?.weights).toEqual({ discovery: 1, conquest: 2 });
    expect(target?.effect).toBe('none');
  });

  it('clamps edited weights to integers between 0 and 100', () => {
    const outOfRange = updateAction(createFactoryActions(), 'duelo', {
      weights: { discovery: -5, conquest: 150 },
    });
    expect(outOfRange.find((a) => a.id === 'duelo')?.weights).toEqual({
      discovery: 0,
      conquest: 100,
    });

    const fractional = updateAction(createFactoryActions(), 'duelo', {
      weights: { discovery: 1.6, conquest: 2.4 },
    });
    expect(fractional.find((a) => a.id === 'duelo')?.weights).toEqual({
      discovery: 2,
      conquest: 2,
    });
  });

  it('locks an effect-bearing factory action to type normal', () => {
    const actions = updateAction(createFactoryActions(), 'congelado', {
      type: 'repeat',
    });
    expect(actions.find((a) => a.id === 'congelado')?.type).toBe('normal');
  });

  it('restores the factory catalog and drops custom actions', () => {
    const edited = addCustomAction(
      updateAction(createFactoryActions(), 'vuelve-girar', { active: false }),
      { name: 'Extra' },
      'custom-1',
    );
    const restored = restoreFactoryDefaults();
    expect(restored.map((a) => a.id)).toEqual([...FACTORY_ACTION_IDS]);
    expect(restored.every((a) => a.active)).toBe(true);
    expect(edited).not.toBe(restored);
  });

  it('rejects starting with zero active actions or empty active names', () => {
    const allInactive = createFactoryActions().map((a) => ({ ...a, active: false }));
    expect(validateActionsForStart(allInactive).valid).toBe(false);
    const unnamed = updateAction(createFactoryActions(), 'abre-regalo', {
      name: '   ',
    });
    expect(validateActionsForStart(unnamed).valid).toBe(false);
  });

  it('does not block start for an empty name on an inactive action', () => {
    const actions = updateAction(createFactoryActions(), 'abre-regalo', {
      name: '   ',
      active: false,
    });
    expect(validateActionsForStart(actions).valid).toBe(true);
  });

  it('rejects weights that are not integers between 0 and 100', () => {
    const invalid = [
      { discovery: -1, conquest: 1 },
      { discovery: 1, conquest: 101 },
      { discovery: 1.5, conquest: 1 },
    ];
    for (const weights of invalid) {
      const actions = createFactoryActions().map((action) =>
        action.id === 'duelo' ? { ...action, weights } : action,
      );
      const result = validateActionsForStart(actions);
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toContain('pesos');
    }

    const boundary = createFactoryActions().map((action) =>
      action.id === 'duelo'
        ? { ...action, weights: { discovery: 0, conquest: 100 } }
        : action,
    );
    expect(validateActionsForStart(boundary).valid).toBe(true);
  });

  it('blocks a phase with zero total weight when phases are enabled', () => {
    const actions = createFactoryActions().map((action) => ({
      ...action,
      weights: { discovery: 0, conquest: 1 },
    }));
    const result = validateActionsForStart(actions, config({ phasesEnabled: true }));
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('descubrimiento');
  });

  it('ignores weights when phases are disabled', () => {
    const actions = createFactoryActions().map((action) => ({
      ...action,
      weights: { discovery: 0, conquest: 0 },
    }));
    expect(
      validateActionsForStart(actions, config({ phasesEnabled: false })).valid,
    ).toBe(true);
  });

  it('normalizeOrders is stable for equal orders', () => {
    const actions = normalizeOrders([
      { ...createFactoryActions()[0], order: 5 },
      { ...createFactoryActions()[1], order: 5 },
    ]);
    expect(actions.map((a) => a.order)).toEqual([0, 1]);
  });
});
