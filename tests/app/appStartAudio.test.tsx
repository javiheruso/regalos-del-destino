import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/App';
import { createFactoryActions } from '../../src/domain/actions';
import { IndexedDbGameRepository } from '../../src/persistence/indexeddb';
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

describe('App start audio unlock', () => {
  it('unlocks audio synchronously when EMPEZAR PARTIDA is pressed', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => manifestResponse()));

    databaseCounter += 1;
    const repository = new IndexedDbGameRepository(
      `regalos-app-start-audio-${databaseCounter}`,
    );
    const voice = new FakeVoice();

    render(
      <App
        repository={repository}
        voice={voice}
        music={new FakeMusicPort()}
        sfx={new FakeSfxPort()}
      />,
    );

    const start = await screen.findByTestId('start-button');
    expect(voice.unlockCount).toBe(0);

    await user.click(start);

    expect(voice.unlockCount).toBe(1);
    await waitFor(() =>
      expect(screen.getByTestId('game-screen')).toBeInTheDocument(),
    );
  });
});
