import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WelcomeScreen } from '../../src/ui/screens/WelcomeScreen';
import { createFactoryActions } from '../../src/domain/actions';
import { DEFAULT_CONFIG } from '../../src/domain/session';

function props(overrides: Partial<Parameters<typeof WelcomeScreen>[0]> = {}) {
  return {
    config: DEFAULT_CONFIG,
    actions: createFactoryActions(),
    errors: [],
    onStart: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
}

describe('WelcomeScreen', () => {
  it('shows the summary and no spin control', () => {
    render(<WelcomeScreen {...props()} />);
    expect(screen.getByTestId('welcome-screen')).toBeInTheDocument();
    expect(screen.getByText('Regalos del Destino')).toBeInTheDocument();
    expect(screen.getByText('16')).toBeInTheDocument();
    expect(screen.queryByTestId('spin-button')).not.toBeInTheDocument();
  });

  it('starts only on explicit click', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(<WelcomeScreen {...props({ onStart })} />);
    expect(onStart).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('start-button'));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('disables start when there are validation errors', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(
      <WelcomeScreen
        {...props({ onStart, errors: ['Debe haber al menos una acción activa.'] })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('al menos una acción activa');
    const button = screen.getByTestId('start-button');
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('opens settings without starting a game', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    const onOpenSettings = vi.fn();
    render(<WelcomeScreen {...props({ onStart, onOpenSettings })} />);
    await user.click(screen.getByTestId('open-settings'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('warns about migrated phases-off settings without starting a game', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <WelcomeScreen
        {...props({
          phasesOff: true,
          migratedFromV1: true,
          onStart,
          onOpenSettings,
        })}
      />,
    );
    const notice = screen.getByTestId('phases-off-notice');
    expect(notice).toHaveTextContent('desactivadas');
    expect(notice).toHaveTextContent('migró desde la V1');
    expect(notice).toHaveTextContent('no habrá apertura colectiva');
    expect(onStart).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('phases-off-settings'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('warns whenever phases are off, even without migration provenance', () => {
    render(<WelcomeScreen {...props({ phasesOff: true })} />);
    const notice = screen.getByTestId('phases-off-notice');
    expect(notice).toHaveTextContent('no habrá apertura colectiva');
    expect(notice).not.toHaveTextContent('migró desde la V1');
  });

  it('hides the phases-off notice when phases are enabled', () => {
    render(<WelcomeScreen {...props({ phasesOff: false })} />);
    expect(screen.queryByTestId('phases-off-notice')).not.toBeInTheDocument();
  });

  it('renders the approved welcome artwork as a decorative background', () => {
    render(
      <WelcomeScreen
        {...props({ backgroundUrl: '/media/images/ui/bienvenida.webp' })}
      />,
    );
    const background = screen.getByTestId('welcome-background');
    expect(background).toHaveAttribute(
      'src',
      '/media/images/ui/bienvenida.webp',
    );
    expect(background).toHaveAttribute('alt', '');
    expect(background).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the HTML title as the visible wordmark when the artwork loads', () => {
    render(
      <WelcomeScreen
        {...props({ backgroundUrl: '/media/images/ui/bienvenida.webp' })}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Regalos del Destino' }),
    ).toHaveClass('welcome__title--over-background');
  });

  it('reveals the HTML title and drops the image when the artwork fails', () => {
    render(
      <WelcomeScreen
        {...props({ backgroundUrl: '/media/images/ui/bienvenida.webp' })}
      />,
    );
    fireEvent.error(screen.getByTestId('welcome-background'));
    expect(screen.queryByTestId('welcome-background')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Regalos del Destino' }),
    ).not.toHaveClass('welcome__title--over-background');
  });
});
