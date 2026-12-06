import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG } from '../../src/domain/session';
import { createInitialState } from '../../src/engine/reducer';
import { IndexedDbGameRepository } from '../../src/persistence/indexeddb';
import { createSnapshot } from '../../src/persistence/snapshot';
import { FakeMusicPort, FakeSfxPort, FakeVoice } from '../helpers/audioDoubles';

let databaseCounter = 0;

function manifestResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      version: 1,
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
      intro: null,
      final: null,
      spin: [],
      wait: [],
      sfx: { spin: null, reveal: null, actions: {} },
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App recovery', () => {
  it('offers a paused recovery, blocks early start and never auto-spins', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => manifestResponse()));

    databaseCounter += 1;
    const repository = new IndexedDbGameRepository(
      `regalos-app-recovery-${databaseCounter}`,
    );
    const recovered = {
      ...createInitialState(DEFAULT_CONFIG, createFactoryActions()),
      phase: 'executing-action' as const,
      turnToken: 4,
      result: {
        actionId: 'cambia-regalo',
        actionName: 'Cambia tu regalo',
        actionType: 'normal' as const,
        actionEffect: 'none' as const,
        image: null,
        audio: null,
        specific: [],
        turnToken: 4,
      },
    };
    await repository.saveSnapshot(createSnapshot(recovered, { spin: 1 }, 123));

    render(
      <App
        repository={repository}
        voice={new FakeVoice()}
        music={new FakeMusicPort()}
        sfx={new FakeSfxPort()}
      />,
    );

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Partida recuperable',
    );
    const shell = screen.getByTestId('app-shell');
    expect(shell).toHaveAttribute('inert');

    // A click on the welcome start button behind the dialog must not start.
    await user.click(screen.getByTestId('start-button'));
    expect(screen.getByTestId('welcome-screen')).toBeInTheDocument();
    expect(screen.queryByTestId('game-screen')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('recover-resume'));

    await waitFor(() =>
      expect(screen.getByTestId('pause-overlay')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('spin-button')).toBeDisabled();
    expect(screen.getByTestId('result-name')).toHaveTextContent(
      'Cambia tu regalo',
    );

    await user.click(screen.getByTestId('resume-button'));
    expect(screen.getByTestId('spin-button')).toBeDisabled();
    expect(screen.getByTestId('advance-button')).toBeEnabled();
  });
});
