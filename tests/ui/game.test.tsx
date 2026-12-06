import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameScreen } from '../../src/ui/screens/GameScreen';
import { createInitialState, selectControls } from '../../src/engine/reducer';
import type { GameState, Phase } from '../../src/engine/types';
import { DEFAULT_CONFIG } from '../../src/domain/session';

function stateAt(phase: Phase, patch: Partial<GameState> = {}): GameState {
  const base = createInitialState();
  return {
    ...base,
    config: { ...DEFAULT_CONFIG, players: 4, rounds: 3 },
    phase,
    ...patch,
  };
}

function renderGame(state: GameState, extra: Partial<Parameters<typeof GameScreen>[0]> = {}) {
  const controls = selectControls(state);
  const handlers = {
    onSpin: vi.fn(),
    onAdvance: vi.fn(),
    onPause: vi.fn(),
    onResume: vi.fn(),
    onAbandon: vi.fn(),
    onVoiceVolume: vi.fn(),
    onMusicVolume: vi.fn(),
    onSfxVolume: vi.fn(),
    onFullscreen: vi.fn(),
    onSkipNarration: vi.fn(),
    onReactivateAudio: vi.fn(),
  };
  render(
    <GameScreen
      state={state}
      controls={controls}
      items={[]}
      resultImage={null}
      remaining={60000}
      elapsed={0}
      storageError={null}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

describe('GameScreen control matrix', () => {
  it('only enables GIRAR while awaiting a spin', () => {
    renderGame(stateAt('awaiting-spin'));
    expect(screen.getByTestId('spin-button')).toBeEnabled();
    expect(screen.getByTestId('advance-button')).toBeDisabled();
  });

  it('only enables SIGUIENTE JUGADOR while executing an action', () => {
    renderGame(stateAt('executing-action'));
    expect(screen.getByTestId('spin-button')).toBeDisabled();
    expect(screen.getByTestId('advance-button')).toBeEnabled();
  });

  it('enables GIRAR in spin-again without advancing the turn', () => {
    renderGame(stateAt('spin-again'));
    expect(screen.getByTestId('spin-button')).toBeEnabled();
    expect(screen.getByTestId('advance-button')).toBeDisabled();
  });

  it.each<Phase>(['spinning', 'narrating-main', 'finished'])(
    'disables both game buttons during %s',
    (phase) => {
      renderGame(stateAt(phase));
      expect(screen.getByTestId('spin-button')).toBeDisabled();
      expect(screen.getByTestId('advance-button')).toBeDisabled();
    },
  );

  it('does not fire a second spin while spinning', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(stateAt('spinning'));
    await user.click(screen.getByTestId('spin-button'));
    expect(handlers.onSpin).not.toHaveBeenCalled();
  });

  it('shows the paused overlay and blocks both buttons', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(stateAt('awaiting-spin', { paused: true }));
    expect(screen.getByTestId('pause-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('spin-button')).toBeDisabled();
    expect(screen.getByTestId('advance-button')).toBeDisabled();
    await user.click(screen.getByTestId('resume-button'));
    expect(handlers.onResume).toHaveBeenCalledTimes(1);
  });
});

describe('GameScreen volumes', () => {
  it('shows presenter 100%, music 25% and effects 45% by default', () => {
    renderGame(stateAt('awaiting-spin'));
    expect(
      (screen.getByLabelText('Volumen del presentador') as HTMLInputElement).value,
    ).toBe('1');
    expect(
      (screen.getByLabelText('Volumen de música') as HTMLInputElement).value,
    ).toBe('0.25');
    expect(
      (screen.getByLabelText('Volumen de efectos') as HTMLInputElement).value,
    ).toBe('0.45');
  });

  it('reports music and effects changes separately', () => {
    const handlers = renderGame(stateAt('awaiting-spin'));
    fireEvent.change(screen.getByLabelText('Volumen de música'), {
      target: { value: '0.5' },
    });
    fireEvent.change(screen.getByLabelText('Volumen de efectos'), {
      target: { value: '0.2' },
    });
    expect(handlers.onMusicVolume).toHaveBeenCalledWith(0.5);
    expect(handlers.onSfxVolume).toHaveBeenCalledWith(0.2);
    expect(handlers.onVoiceVolume).not.toHaveBeenCalled();
  });
});

describe('GameScreen result and timer', () => {
  it('shows a visible fallback with the action name when the image is missing', () => {
    const state = stateAt('executing-action', {
      result: {
        actionId: 'cambia-regalo',
        actionName: 'Cambia tu regalo',
        actionType: 'normal',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state);
    expect(screen.getByTestId('result-name')).toHaveTextContent('Cambia tu regalo');
    expect(screen.getByTestId('roller')).toHaveTextContent('Cambia tu regalo');
  });

  it('ends the spinning strip on the action the engine already selected', () => {
    const state = stateAt('spinning', {
      result: {
        actionId: 'roba-cerrado',
        actionName: 'Roba un regalo cerrado',
        actionType: 'normal',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state, {
      items: [
        { id: 'cambia-regalo', name: 'Cambia tu regalo', imageUrl: null },
        { id: 'roba-cerrado', name: 'Roba un regalo cerrado', imageUrl: null },
      ],
    });
    const cards = screen.getAllByTestId('roller-card');
    expect(cards[0]).toHaveAttribute('data-action-id', 'roba-cerrado');
  });

  it('shows the remaining time for time-based modes', () => {
    const state = stateAt('awaiting-spin', {
      config: { ...DEFAULT_CONFIG, completionMode: 'time', durationMinutes: 1 },
    });
    renderGame(state, { remaining: 45000 });
    expect(screen.getByTestId('timer')).toHaveTextContent('00:45');
  });

  it('shows elapsed time for rounds mode', () => {
    renderGame(stateAt('awaiting-spin'), { elapsed: 65000 });
    expect(screen.getByTestId('timer')).toHaveTextContent('01:05');
  });

  it('surfaces pending-end and storage warnings', () => {
    renderGame(
      stateAt('executing-action', { pendingEnd: true }),
      { storageError: 'No hay espacio de almacenamiento suficiente.' },
    );
    expect(screen.getByRole('status')).toHaveTextContent('Se ha agotado el tiempo');
    expect(screen.getByRole('alert')).toHaveTextContent('No hay espacio');
  });
});

describe('GameScreen artwork', () => {
  it('renders the stage background and brand logo when provided', () => {
    renderGame(stateAt('awaiting-spin'), {
      backgroundUrl: '/media/images/ui/escenario.webp',
      logoUrl: '/media/images/ui/logo.png',
    });
    expect(screen.getByTestId('game-background')).toHaveAttribute(
      'src',
      '/media/images/ui/escenario.webp',
    );
    expect(screen.getByTestId('game-background')).toHaveAttribute('alt', '');
    expect(screen.getByTestId('game-logo')).toHaveAttribute(
      'src',
      '/media/images/ui/logo.png',
    );
    expect(screen.getByTestId('game-logo')).toHaveAttribute(
      'alt',
      'Regalos del Destino',
    );
  });

  it('shows the selected action description below the result', () => {
    const state = stateAt('executing-action', {
      result: {
        actionId: 'cambia-regalo',
        actionName: 'Cambia tu regalo',
        actionType: 'normal',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state);
    expect(
      screen.getByText(
        'Elige a la persona que quieras e intercambia tu regalo por el suyo.',
      ),
    ).toBeInTheDocument();
  });
});

describe('GameScreen audio fallbacks', () => {
  it.each(['intro', 'narrating-main'] as const)(
    'offers an accessible way to continue during %s',
    async (phase) => {
      const user = userEvent.setup();
      const handlers = renderGame(stateAt(phase));
      const skip = screen.getByTestId('skip-narration');
      expect(skip).toBeEnabled();
      await user.click(skip);
      expect(handlers.onSkipNarration).toHaveBeenCalledTimes(1);
    },
  );

  it('does not show the skip control while awaiting a spin', () => {
    renderGame(stateAt('awaiting-spin'));
    expect(screen.queryByTestId('skip-narration')).not.toBeInTheDocument();
  });

  it('shows a reactivation control after a blocked autoplay', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(stateAt('awaiting-spin', { audioBlocked: true }));
    const button = screen.getByTestId('reactivate-audio');
    await user.click(button);
    expect(handlers.onReactivateAudio).toHaveBeenCalledTimes(1);
  });
});
