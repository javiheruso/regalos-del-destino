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
    onOpeningEnded: vi.fn(),
    onBreakFreeze: vi.fn(),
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
  it('keeps the audio controls behind a closed icon toggle in the header', async () => {
    const user = userEvent.setup();
    renderGame(stateAt('awaiting-spin'));
    const toggle = screen.getByTestId('toggle-game-audio-settings');
    expect(toggle.closest('.game__header-actions')).not.toBeNull();
    expect(toggle).toHaveAccessibleName('Mostrar ajustes de audio');
    expect(screen.getByTestId('audio-toggle-icon')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'game-audio-settings');
    expect(screen.queryByTestId('game-audio-settings')).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Volumen del presentador'),
    ).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Ocultar ajustes de audio');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('game-audio-settings')).toBeInTheDocument();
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

  it('toggles the audio panel from the keyboard', async () => {
    const user = userEvent.setup();
    renderGame(stateAt('awaiting-spin'));
    const toggle = screen.getByTestId('toggle-game-audio-settings');
    toggle.focus();
    expect(toggle).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('game-audio-settings')).toBeInTheDocument();

    await user.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('game-audio-settings')).not.toBeInTheDocument();
  });

  it('reports music and effects changes separately', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(stateAt('awaiting-spin'));
    await user.click(screen.getByTestId('toggle-game-audio-settings'));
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
        actionEffect: 'none',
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
        actionEffect: 'none',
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
        actionEffect: 'none',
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

describe('GameScreen V2 badges and opening', () => {
  it('shows the discovery segment and clock direction', () => {
    renderGame(stateAt('awaiting-spin'));
    expect(screen.getByTestId('segment-badge')).toHaveTextContent('Descubrimiento');
    expect(screen.getByTestId('direction')).toHaveTextContent('Horario');
  });

  it('shows the conquest segment and counter-clockwise direction', () => {
    renderGame(
      stateAt('awaiting-spin', { segment: 'conquest', direction: -1 }),
    );
    expect(screen.getByTestId('segment-badge')).toHaveTextContent('Conquista');
    expect(screen.getByTestId('direction')).toHaveTextContent('Antihorario');
  });

  it('hides the segment badge when phases are disabled', () => {
    renderGame(
      stateAt('awaiting-spin', {
        config: { ...DEFAULT_CONFIG, phasesEnabled: false },
      }),
    );
    expect(screen.queryByTestId('segment-badge')).not.toBeInTheDocument();
  });

  it('shows the global freeze counter without attaching it to a player', () => {
    renderGame(stateAt('awaiting-spin', { activeFreeze: { remaining: 2 } }));
    expect(screen.getByTestId('freeze-badge')).toHaveTextContent('Congelado (2)');
  });

  it('shows round progress instead of an active player', () => {
    renderGame(
      stateAt('awaiting-spin', {
        round: 2,
        confirmedTurns: 5,
        player: 2,
      }),
    );
    expect(screen.getByTestId('round-progress')).toHaveTextContent('1/4');
    expect(screen.queryByText('Jugador')).not.toBeInTheDocument();
  });

  it('offers its own continue control during the collective opening', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(
      stateAt('collective-opening', {
        segment: 'discovery',
        pendingSegment: 'conquest',
        openingDone: false,
      }),
    );
    expect(screen.getByTestId('opening-panel')).toHaveTextContent(
      'Apertura colectiva',
    );
    expect(screen.queryByTestId('spin-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('advance-button')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('opening-continue'));
    expect(handlers.onOpeningEnded).toHaveBeenCalledTimes(1);
  });

  it('shows only the opening confirmation for a restored paused opening', async () => {
    const user = userEvent.setup();
    const handlers = renderGame(
      stateAt('collective-opening', {
        segment: 'discovery',
        pendingSegment: 'conquest',
        openingDone: false,
        openingRestored: true,
        paused: true,
      }),
    );
    expect(screen.getByTestId('opening-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('pause-overlay')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('opening-continue'));
    expect(handlers.onOpeningEnded).toHaveBeenCalledTimes(1);
  });

  it('offers the break-shield decision only with an active freeze', async () => {
    const user = userEvent.setup();
    const state = stateAt('executing-action', {
      activeFreeze: { remaining: 2 },
      result: {
        actionId: 'rompe-escudo',
        actionName: 'Rompe el escudo',
        actionType: 'normal',
        actionEffect: 'break-shield',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    const handlers = renderGame(state);
    expect(screen.getByTestId('break-freeze')).toBeInTheDocument();
    await user.click(screen.getByTestId('break-freeze-confirm'));
    expect(handlers.onBreakFreeze).toHaveBeenCalledWith(true);
    await user.click(screen.getByTestId('break-freeze-cancel'));
    expect(handlers.onBreakFreeze).toHaveBeenCalledWith(false);
  });

  it('never offers the break-freeze decision on the terminal action', () => {
    const state = stateAt('executing-action', {
      config: { ...DEFAULT_CONFIG, players: 2, rounds: 1 },
      player: 2,
      confirmedTurns: 1,
      activeFreeze: { remaining: 2 },
      result: {
        actionId: 'rompe-escudo',
        actionName: 'Rompe el escudo',
        actionType: 'normal',
        actionEffect: 'break-shield',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state);
    expect(screen.queryByTestId('break-freeze')).not.toBeInTheDocument();
    expect(screen.getByTestId('advance-button')).toBeDisabled();
  });

  it('shows a discreet final-stretch badge once a warning was delivered', () => {
    renderGame(
      stateAt('awaiting-spin', {
        finalStretchWarnings: {
          lastRound: true,
          lastTurn: false,
          lastMinute: false,
        },
      }),
    );
    expect(screen.getByTestId('final-stretch-badge')).toHaveTextContent(
      'Recta final',
    );
  });

  it('hides the final-stretch badge before the first warning', () => {
    renderGame(stateAt('awaiting-spin'));
    expect(
      screen.queryByTestId('final-stretch-badge'),
    ).not.toBeInTheDocument();
  });

  it('shows the automatic-close hint while executing an action', () => {
    renderGame(stateAt('executing-action'));
    expect(screen.getByTestId('courtesy-hint')).toHaveTextContent(
      'La última acción se cierra sola',
    );
  });

  it('disables every game control and only promises the automatic close on the terminal action', () => {
    const state = stateAt('executing-action', {
      config: { ...DEFAULT_CONFIG, players: 2, rounds: 1 },
      player: 2,
      confirmedTurns: 1,
      result: {
        actionId: 'cambia-regalo',
        actionName: 'Cambia tu regalo',
        actionType: 'normal',
        actionEffect: 'none',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state);
    expect(selectControls(state).terminal).toBe(true);
    expect(screen.getByTestId('spin-button')).toBeDisabled();
    expect(screen.getByTestId('advance-button')).toBeDisabled();
    expect(screen.getByTestId('terminal-close-hint')).toHaveTextContent(
      'se cerrará sola',
    );
    expect(screen.queryByTestId('courtesy-hint')).not.toBeInTheDocument();
  });

  it('keeps the normal advance button for a break-shield turn without a freeze', () => {
    const state = stateAt('executing-action', {
      result: {
        actionId: 'rompe-escudo',
        actionName: 'Rompe el escudo',
        actionType: 'normal',
        actionEffect: 'break-shield',
        image: null,
        audio: null,
        specific: [],
        turnToken: 0,
      },
    });
    renderGame(state);
    expect(screen.getByTestId('advance-button')).toBeEnabled();
    expect(screen.queryByTestId('break-freeze')).not.toBeInTheDocument();
  });
});
