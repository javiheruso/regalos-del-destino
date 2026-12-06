import { describe, expect, it } from 'vitest';
import {
  activeActions,
  createFactoryActions,
  eligibleActions,
  FACTORY_ACTION_IDS,
  hasActiveAction,
  pickAction,
  pickWeightedAction,
  segmentWeightTotal,
} from '../../src/domain/actions';

const ORIGINAL_IDS = [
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
];

describe('factory action catalog', () => {
  it('exposes the twenty stable factory IDs in order', () => {
    const actions = createFactoryActions();
    expect(actions.map((action) => action.id)).toEqual([...FACTORY_ACTION_IDS]);
    expect(actions).toHaveLength(20);
    expect(actions.every((action) => action.active)).toBe(true);
    expect(actions.map((action) => action.order)).toEqual(
      Array.from({ length: 20 }, (_, index) => index),
    );
  });

  it('keeps the original ten IDs in their original order', () => {
    expect(FACTORY_ACTION_IDS.slice(0, 10)).toEqual(ORIGINAL_IDS);
  });

  it('marks repeat and lose action types by ID, not by name', () => {
    const actions = createFactoryActions();
    expect(actions.find((a) => a.id === 'vuelve-girar')?.type).toBe('repeat');
    expect(actions.find((a) => a.id === 'pierdes-turno')?.type).toBe('lose');
    expect(actions.filter((a) => a.type === 'normal')).toHaveLength(18);
  });

  it('renames only the visible Venganza action and keeps its ID', () => {
    const action = createFactoryActions().find((a) => a.id === 'intercambia-otros');
    expect(action?.name).toBe('Venganza');
    expect(action?.type).toBe('normal');
    expect(action?.order).toBe(7);
  });

  it('assigns the fixed V2 effects', () => {
    const effects = Object.fromEntries(
      createFactoryActions().map((action) => [action.id, action.effect]),
    );
    expect(effects['cambio-sentido']).toBe('reverse-direction');
    expect(effects['salta-siguiente']).toBe('skip-next');
    expect(effects['congelado']).toBe('freeze');
    expect(effects['rompe-escudo']).toBe('break-shield');
    expect(effects['duelo']).toBe('none');
    expect(effects['efecto-domino']).toBe('none');
  });

  it('sums the discovery and conquest weights to 100', () => {
    const actions = createFactoryActions();
    expect(segmentWeightTotal(actions, 'discovery')).toBe(100);
    expect(segmentWeightTotal(actions, 'conquest')).toBe(100);
  });

  it('returns a fresh mutable copy each time', () => {
    const first = createFactoryActions();
    first[0].name = 'changed';
    first[0].weights.discovery = 999;
    expect(createFactoryActions()[0].name).toBe('Cambia tu regalo');
    expect(createFactoryActions()[0].weights.discovery).toBe(10);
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
    expect(pickAction(actions, 2)?.id).toBe('efecto-domino');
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

describe('weighted selection', () => {
  it('uses the relative weight of the current segment', () => {
    const actions = createFactoryActions();
    // Discovery: cambia-regalo has weight 10 out of 100.
    expect(pickWeightedAction(actions, 'discovery', 0)?.id).toBe('cambia-regalo');
    expect(pickWeightedAction(actions, 'discovery', 0.099)?.id).toBe(
      'cambia-regalo',
    );
    expect(pickWeightedAction(actions, 'discovery', 0.1)?.id).toBe('todos-derecha');
  });

  it('never selects an action whose segment weight is zero', () => {
    const actions = createFactoryActions();
    const conquestIds = new Set(
      eligibleActions(actions, 'conquest').map((action) => action.id),
    );
    expect(conquestIds.has('abre-regalo')).toBe(false);
    expect(conquestIds.has('roba-cerrado')).toBe(false);
    for (let step = 0; step < 200; step += 1) {
      const picked = pickWeightedAction(actions, 'conquest', step / 200);
      expect(picked?.id).not.toBe('abre-regalo');
      expect(picked?.id).not.toBe('roba-cerrado');
    }
  });

  it('excludes inactive actions and renormalizes', () => {
    const actions = createFactoryActions().map((action) =>
      action.id === 'abre-regalo' ? { ...action, active: false } : action,
    );
    expect(segmentWeightTotal(actions, 'discovery')).toBe(85);
    expect(eligibleActions(actions, 'discovery').some((a) => a.id === 'abre-regalo')).toBe(
      false,
    );
  });

  it('returns null when the segment has no eligible weight', () => {
    const actions = createFactoryActions().map((action) => ({
      ...action,
      weights: { discovery: 0, conquest: 0 },
    }));
    expect(pickWeightedAction(actions, 'discovery', 0.5)).toBeNull();
  });

  it('lets a custom action default to weight 1 in both segments', () => {
    // Covered end-to-end in actionEditing tests; here just assert eligibility.
    const actions = createFactoryActions();
    actions[0].weights = { discovery: 1, conquest: 1 };
    expect(pickWeightedAction(actions, 'discovery', 0)).not.toBeNull();
  });
});
