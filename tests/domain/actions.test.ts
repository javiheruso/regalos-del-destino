import { describe, expect, it } from 'vitest';
import {
  activeActions,
  createFactoryActions,
  FACTORY_ACTION_IDS,
  hasActiveAction,
  pickAction,
} from '../../src/domain/actions';

describe('factory action catalog', () => {
  it('exposes the ten stable factory IDs in order', () => {
    const actions = createFactoryActions();
    expect(actions.map((action) => action.id)).toEqual([...FACTORY_ACTION_IDS]);
    expect(actions.every((action) => action.active)).toBe(true);
  });

  it('marks repeat and lose action types by ID, not by name', () => {
    const actions = createFactoryActions();
    expect(actions.find((a) => a.id === 'vuelve-girar')?.type).toBe('repeat');
    expect(actions.find((a) => a.id === 'pierdes-turno')?.type).toBe('lose');
    expect(actions.filter((a) => a.type === 'normal')).toHaveLength(8);
  });

  it('returns a fresh mutable copy each time', () => {
    const first = createFactoryActions();
    first[0].name = 'changed';
    expect(createFactoryActions()[0].name).toBe('Cambia tu regalo');
  });
});

describe('uniform selection', () => {
  it('picks by uniform index across active actions only', () => {
    const actions = createFactoryActions().map((action) => ({
      ...action,
      active: action.id === 'cambia-regalo' || action.id === 'abre-regalo',
    }));
    expect(pickAction(actions, 0)?.id).toBe('cambia-regalo');
    expect(pickAction(actions, 0.49)?.id).toBe('cambia-regalo');
    expect(pickAction(actions, 0.5)?.id).toBe('abre-regalo');
    expect(pickAction(actions, 0.999999)?.id).toBe('abre-regalo');
  });

  it('clamps out-of-range random values', () => {
    const actions = createFactoryActions();
    expect(pickAction(actions, -1)?.id).toBe('cambia-regalo');
    expect(pickAction(actions, 2)?.id).toBe('pierdes-turno');
  });

  it('returns null when there are no active actions', () => {
    const actions = createFactoryActions().map((action) => ({
      ...action,
      active: false,
    }));
    expect(pickAction(actions, 0.5)).toBeNull();
    expect(hasActiveAction(actions)).toBe(false);
    expect(activeActions(actions)).toEqual([]);
  });
});
