import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openDB } from 'idb';
import { App } from '../../src/App';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG } from '../../src/domain/session';
import { IndexedDbGameRepository } from '../../src/persistence/indexeddb';
import { FakeMusicPort, FakeSfxPort, FakeVoice } from '../helpers/audioDoubles';

let databaseCounter = 0;

function manifestResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => ({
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
      music: { welcome: null, background: null, finish: null },
      phases: { opening: null },
      intro: null,
      final: null,
      spin: [],
      wait: [],
      sfx: { spin: null, reveal: null, opening: null, actions: {} },
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App V1 migration', () => {
  it('keeps the original ten active when V1 settings exist without an actions record', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => manifestResponse()));

    databaseCounter += 1;
    const name = `regalos-app-migration-${databaseCounter}`;
    const repository = new IndexedDbGameRepository(name);
    // Create the stores, then write a raw v1 settings record and no actions.
    await repository.loadSettings();
    const db = await openDB(name, 1);
    const {
      phasesEnabled: _p,
      freezeTurns: _f,
      ...v1Config
    } = DEFAULT_CONFIG;
    await db.put('settings', { version: 1, data: v1Config }, 'singleton');
    db.close();

    render(
      <App
        repository={repository}
        voice={new FakeVoice()}
        music={new FakeMusicPort()}
        sfx={new FakeSfxPort()}
      />,
    );

    await screen.findByTestId('welcome-screen');
    // Migrated V1 settings keep phases off and surface a visible notice with
    // settings access, without enabling anything automatically.
    expect(await screen.findByTestId('phases-off-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('game-screen')).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await repository.loadActions()).not.toBeNull();
    });

    const saved = await repository.loadActions();
    expect(saved).toHaveLength(20);
    const active = saved?.filter((action) => action.active) ?? [];
    expect(active).toHaveLength(10);
    expect(saved?.find((a) => a.id === 'cambio-sentido')?.active).toBe(false);
    expect(saved?.find((a) => a.id === 'cambia-regalo')?.active).toBe(true);
    // The welcome summary reflects the conservative draw pool.
    expect(screen.getByTestId('welcome-screen')).toHaveTextContent('10');
  });

  it('keeps warning about phases off after saving the migrated settings unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => manifestResponse()));

    databaseCounter += 1;
    const name = `regalos-app-migration-save-${databaseCounter}`;
    const repository = new IndexedDbGameRepository(name);
    await repository.loadSettings();
    const db = await openDB(name, 1);
    const {
      phasesEnabled: _p,
      freezeTurns: _f,
      ...v1Config
    } = DEFAULT_CONFIG;
    await db.put('settings', { version: 1, data: v1Config }, 'singleton');
    db.close();

    const user = userEvent.setup();
    render(
      <App
        repository={repository}
        voice={new FakeVoice()}
        music={new FakeMusicPort()}
        sfx={new FakeSfxPort()}
      />,
    );

    await screen.findByTestId('welcome-screen');
    expect(await screen.findByTestId('phases-off-notice')).toBeInTheDocument();

    // Saving settings without enabling the toggle writes a v2 record, so the
    // migration provenance is gone. The warning must remain because phases are
    // still off and the collective opening will never run.
    await user.click(screen.getByTestId('open-settings'));
    await user.click(screen.getByTestId('save-settings'));
    expect(await screen.findByTestId('phases-off-notice')).toBeInTheDocument();
    expect(screen.getByTestId('phases-off-notice')).toHaveTextContent(
      'no habrá apertura colectiva',
    );

    const saved = await repository.loadSettings();
    expect(saved?.phasesEnabled).toBe(false);
  });
});
