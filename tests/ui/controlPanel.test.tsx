import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ControlPanel } from '../../src/ui/screens/ControlPanel';
import { createFactoryActions } from '../../src/domain/actions';
import { addCustomAction } from '../../src/domain/actionEditing';
import { DEFAULT_CONFIG } from '../../src/domain/session';
import { createFallbackManifest } from '../../src/resources/manifest';

function props(overrides: Partial<Parameters<typeof ControlPanel>[0]> = {}) {
  return {
    config: DEFAULT_CONFIG,
    actions: createFactoryActions(),
    manifest: createFallbackManifest(),
    assetUrls: {},
    baseUrl: '/',
    storageError: null,
    onSave: vi.fn(async () => undefined),
    onClose: vi.fn(),
    onUploadAsset: vi.fn(async () => ({ ref: null, url: null, error: null })),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ControlPanel settings', () => {
  it('saves valid settings', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    const players = screen.getByLabelText('Jugadores');
    await user.clear(players);
    await user.type(players, '8');
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const [config, actions] = vi.mocked(base.onSave).mock.calls[0];
    expect(config.players).toBe(8);
    expect(actions).toHaveLength(20);
  });

  it('blocks save when there are zero active actions', async () => {
    const user = userEvent.setup();
    const base = props({
      actions: createFactoryActions().map((action) => ({
        ...action,
        active: false,
      })),
    });
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('save-settings'));
    expect(screen.getByText(/al menos una acción activa/)).toBeInTheDocument();
    expect(base.onSave).not.toHaveBeenCalled();
  });

  it('blocks save with an invalid player count', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    const players = screen.getByLabelText('Jugadores');
    await user.clear(players);
    await user.type(players, '1');
    await user.click(screen.getByTestId('save-settings'));
    expect(screen.getByRole('alert')).toHaveTextContent(/jugadores/i);
    expect(base.onSave).not.toHaveBeenCalled();
  });

  it('blocks save when the freeze duration exceeds the UI limit', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    const freeze = screen.getByLabelText('Congelación (turnos efectivos)');
    fireEvent.change(freeze, { target: { value: '11' } });
    await user.click(screen.getByTestId('save-settings'));
    expect(screen.getByRole('alert')).toHaveTextContent(/congelación/i);
    expect(base.onSave).not.toHaveBeenCalled();
  });
});

describe('ControlPanel volumes', () => {
  it('saves the three persistent volume levels', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);

    expect(
      (screen.getByLabelText('Volumen del presentador') as HTMLInputElement).value,
    ).toBe('1');
    expect(
      (screen.getByLabelText('Volumen de música') as HTMLInputElement).value,
    ).toBe('0.25');
    expect(
      (screen.getByLabelText('Volumen de efectos') as HTMLInputElement).value,
    ).toBe('0.45');

    fireEvent.change(screen.getByLabelText('Volumen de música'), {
      target: { value: '0.5' },
    });
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const [config] = vi.mocked(base.onSave).mock.calls[0];
    expect(config.musicVolume).toBe(0.5);
    expect(config.voiceVolume).toBe(1);
    expect(config.sfxVolume).toBe(0.45);
  });
});

describe('ControlPanel action editor', () => {
  it('adds a custom action and saves it', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.type(
      screen.getByPlaceholderText('Nombre de la acción'),
      'Nueva acción',
    );
    await user.click(screen.getByRole('button', { name: 'Añadir acción' }));
    expect(screen.getByDisplayValue('Nueva acción')).toBeInTheDocument();
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions).toHaveLength(21);
    expect(actions.at(-1)?.name).toBe('Nueva acción');
    expect(actions.at(-1)?.type).toBe('normal');
    expect(actions.at(-1)?.isFactory).toBe(false);
  });

  it('toggles an action inactive before saving', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('toggle-active-cambia-regalo'));
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions.find((action) => action.id === 'cambia-regalo')?.active).toBe(
      false,
    );
  });

  it('restores factory defaults with confirmation', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const withCustom = addCustomAction(
      createFactoryActions(),
      { name: 'Temporal' },
      'custom-1',
    );
    const base = props({ actions: withCustom });
    render(<ControlPanel {...base} />);
    expect(screen.getByTestId('action-row-custom-1')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Restaurar predeterminadas' }),
    );
    expect(screen.queryByTestId('action-row-custom-1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions).toHaveLength(20);
    expect(actions.every((action) => action.isFactory)).toBe(true);
  });

  it('does not restore when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const withCustom = addCustomAction(
      createFactoryActions(),
      { name: 'Temporal' },
      'custom-1',
    );
    render(<ControlPanel {...props({ actions: withCustom })} />);
    await user.click(
      screen.getByRole('button', { name: 'Restaurar predeterminadas' }),
    );
    expect(screen.getByTestId('action-row-custom-1')).toBeInTheDocument();
  });

  it('uploads an image and saves the asset ref', async () => {
    const user = userEvent.setup();
    const onUploadAsset = vi.fn(async () => ({
      ref: 'asset:abc',
      url: 'blob:preview',
      error: null,
    }));
    const base = props({ onUploadAsset, assetUrls: { abc: 'blob:fresh' } });
    render(<ControlPanel {...base} />);
    const row = screen.getByTestId('action-row-cambia-regalo');
    const file = new File(['image-bytes'], 'foto.png', { type: 'image/png' });
    await user.upload(within(row).getByLabelText('Imagen'), file);
    await waitFor(() =>
      expect(onUploadAsset).toHaveBeenCalledWith(file, 'image'),
    );
    await within(row).findByRole('img');
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions.find((action) => action.id === 'cambia-regalo')?.image).toBe(
      'asset:abc',
    );
  });

  it('shows previews from the shared asset URL map', () => {
    const actions = createFactoryActions();
    actions[0] = { ...actions[0], image: 'asset:abc' };
    render(
      <ControlPanel
        {...props({ actions, assetUrls: { abc: 'blob:fresh-url' } })}
      />,
    );
    const row = screen.getByTestId('action-row-cambia-regalo');
    expect(within(row).getByRole('img')).toHaveAttribute(
      'src',
      'blob:fresh-url',
    );
  });

  it('surfaces an upload error without saving a ref', async () => {
    const user = userEvent.setup();
    const onUploadAsset = vi.fn(async () => ({
      ref: null,
      url: null,
      error: 'No se pudo decodificar la imagen.',
    }));
    render(<ControlPanel {...props({ onUploadAsset })} />);
    const row = screen.getByTestId('action-row-cambia-regalo');
    const file = new File(['bad'], 'foto.png', { type: 'image/png' });
    await user.upload(within(row).getByLabelText('Imagen'), file);
    expect(
      await screen.findByText('No se pudo decodificar la imagen.'),
    ).toBeInTheDocument();
  });

  it('deletes a custom action before saving', async () => {
    const user = userEvent.setup();
    const withCustom = addCustomAction(
      createFactoryActions(),
      { name: 'Temporal' },
      'custom-1',
    );
    const base = props({ actions: withCustom });
    render(<ControlPanel {...base} />);
    const row = screen.getByTestId('action-row-custom-1');
    await user.click(within(row).getByRole('button', { name: 'Eliminar Temporal' }));
    expect(screen.queryByTestId('action-row-custom-1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions.some((action) => action.id === 'custom-1')).toBe(false);
  });

  it('moves an action down and saves the new order', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(
      screen.getByRole('button', { name: 'Bajar Cambia tu regalo' }),
    );
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions[0].id).toBe('todos-derecha');
    expect(actions[1].id).toBe('cambia-regalo');
  });
});

describe('ControlPanel phases and weights', () => {
  it('shows the phase toggle, freeze duration and weight totals', () => {
    render(<ControlPanel {...props()} />);
    expect(screen.getByTestId('toggle-phases')).toBeChecked();
    expect(screen.getByLabelText('Congelación (turnos efectivos)')).toHaveValue(3);
    expect(screen.getByTestId('discovery-total')).toHaveTextContent('100');
    expect(screen.getByTestId('conquest-total')).toHaveTextContent('100');
    expect(screen.queryByTestId('phases-off-warning')).not.toBeInTheDocument();
  });

  it('warns that disabling phases disables the collective opening', async () => {
    const user = userEvent.setup();
    render(<ControlPanel {...props()} />);
    await user.click(screen.getByTestId('toggle-phases'));
    expect(screen.getByTestId('toggle-phases')).not.toBeChecked();
    expect(screen.getByTestId('phases-off-warning')).toHaveTextContent(
      'apertura colectiva',
    );
  });

  it('saves edited per-segment weights', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    const input = screen.getByLabelText('Peso de descubrimiento de Cambia tu regalo');
    await user.clear(input);
    await user.type(input, '99');
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(
      actions.find((action) => action.id === 'cambia-regalo')?.weights.discovery,
    ).toBe(99);
  });

  it('clamps typed weights to the 0..100 range before saving', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    const input = screen.getByLabelText(
      'Peso de descubrimiento de Cambia tu regalo',
    );
    await user.clear(input);
    await user.type(input, '150');
    expect(input).toHaveValue(100);
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(
      actions.find((action) => action.id === 'cambia-regalo')?.weights.discovery,
    ).toBe(100);
  });

  it('blocks saving when an enabled phase has zero total weight', async () => {
    const user = userEvent.setup();
    const actions = createFactoryActions().map((action) => ({
      ...action,
      weights: { discovery: 0, conquest: 1 },
    }));
    const base = props({ actions });
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('save-settings'));
    expect(screen.getByText(/descubrimiento no tiene acciones con peso/)).toBeInTheDocument();
    expect(base.onSave).not.toHaveBeenCalled();
  });

  it('hides the weight editor and states the uniform fallback when phases are off', () => {
    render(
      <ControlPanel
        {...props({ config: { ...DEFAULT_CONFIG, phasesEnabled: false } })}
      />,
    );
    expect(
      screen.getByText(/sorteo uniforme entre las acciones activas/),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Peso de descubrimiento de Cambia tu regalo'),
    ).not.toBeInTheDocument();
  });

  it('shows the fixed effect and locks the type of effect-bearing actions', () => {
    render(<ControlPanel {...props()} />);
    expect(screen.getByTestId('effect-congelado')).toHaveValue('Congela');
    expect(screen.getByTestId('effect-duelo')).toHaveValue('Narrativa');
    const row = screen.getByTestId('action-row-congelado');
    expect(within(row).getByLabelText('Tipo')).toBeDisabled();
  });
});
