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

describe('action editing', () => {
  it('creates custom actions as normal by default', () => {
    const action = createCustomAction({ name: 'Mi acción' }, 'custom-1');
    expect(action.type).toBe('normal');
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
    expect(actions).toHaveLength(11);
    expect(actions.at(-1)?.id).toBe('custom-1');
    expect(actions.map((a) => a.order)).toEqual(
      Array.from({ length: 11 }, (_, i) => i),
    );
  });

  it('reorders with moveAction and keeps contiguous order', () => {
    const actions = moveAction(createFactoryActions(), 'pierdes-turno', -1);
    expect(actions.at(-1)?.id).toBe('vuelve-girar');
    expect(actions.at(-2)?.id).toBe('pierdes-turno');
    expect(actions.map((a) => a.order)).toEqual(
      Array.from({ length: 10 }, (_, i) => i),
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

  it('normalizeOrders is stable for equal orders', () => {
    const actions = normalizeOrders([
      { ...createFactoryActions()[0], order: 5 },
      { ...createFactoryActions()[1], order: 5 },
    ]);
    expect(actions.map((a) => a.order)).toEqual([0, 1]);
  });
});
