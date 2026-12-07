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

describe('ControlPanel audio settings', () => {
  it('keeps the audio controls closed until the user opens them', async () => {
    const user = userEvent.setup();
    render(<ControlPanel {...props()} />);
    const toggle = screen.getByTestId('toggle-audio-settings');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('audio-settings')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Volumen de música')).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('audio-settings')).toBeInTheDocument();
    expect(
      (screen.getByLabelText('Volumen de música') as HTMLInputElement).value,
    ).toBe('0.25');
  });

  it('saves the three persistent volume levels', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('toggle-audio-settings'));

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
  it('renders compact rows with image, name and activation tick', async () => {
    const user = userEvent.setup();
    render(<ControlPanel {...props()} />);

    const row = screen.getByTestId('action-row-cambia-regalo');
    expect(within(row).getByText('Cambia tu regalo')).toBeInTheDocument();
    // Without a manifest image the compact row keeps a visual placeholder.
    expect(within(row).getByText('Sin imagen')).toBeInTheDocument();
    expect(within(row).getByTestId('toggle-active-cambia-regalo')).toBeChecked();
    // The remaining settings live behind the row, not in the compact list.
    expect(
      screen.queryByLabelText('Peso de descubrimiento de Cambia tu regalo'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId('open-action-cambia-regalo'));
    const detail = screen.getByTestId('action-detail-cambia-regalo');
    expect(
      within(detail).getByLabelText('Peso de descubrimiento de Cambia tu regalo'),
    ).toBeInTheDocument();
    expect(within(detail).getByLabelText('Descripción')).toBeInTheDocument();

    await user.click(screen.getByTestId('action-detail-back'));
    expect(
      screen.queryByTestId('action-detail-cambia-regalo'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('action-row-cambia-regalo')).toBeInTheDocument();
  });

  it('adds a custom action and saves it', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.type(
      screen.getByPlaceholderText('Nombre de la acción'),
      'Nueva acción',
    );
    await user.click(screen.getByRole('button', { name: 'Añadir acción' }));
    expect(
      within(screen.getByRole('list', { name: 'Lista de acciones' })).getByText(
        'Nueva acción',
      ),
    ).toBeInTheDocument();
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
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
    const detail = screen.getByTestId('action-detail-cambia-regalo');
    const file = new File(['image-bytes'], 'foto.png', { type: 'image/png' });
    await user.upload(within(detail).getByLabelText('Imagen'), file);
    await waitFor(() =>
      expect(onUploadAsset).toHaveBeenCalledWith(file, 'image'),
    );
    await within(detail).findByRole('img');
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
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
    const detail = screen.getByTestId('action-detail-cambia-regalo');
    const file = new File(['bad'], 'foto.png', { type: 'image/png' });
    await user.upload(within(detail).getByLabelText('Imagen'), file);
    expect(
      await screen.findByText('No se pudo decodificar la imagen.'),
    ).toBeInTheDocument();
  });

  it('deletes a custom action from its detail view', async () => {
    const user = userEvent.setup();
    const withCustom = addCustomAction(
      createFactoryActions(),
      { name: 'Temporal' },
      'custom-1',
    );
    const base = props({ actions: withCustom });
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('open-action-custom-1'));
    const detail = screen.getByTestId('action-detail-custom-1');
    await user.click(within(detail).getByRole('button', { name: 'Eliminar Temporal' }));
    expect(screen.queryByTestId('action-row-custom-1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(actions.some((action) => action.id === 'custom-1')).toBe(false);
  });

  it('moves an action down from its detail view and saves the new order', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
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

  it('saves edited per-segment weights from the action detail view', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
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
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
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

  it('replaces a focused zero when typing a new weight and still allows zero', async () => {
    const user = userEvent.setup();
    const base = props();
    render(<ControlPanel {...base} />);
    await user.click(screen.getByTestId('open-action-abre-regalo'));
    const input = screen.getByLabelText('Peso de conquista de Abre tu regalo');

    expect(input).toHaveValue(0);
    await user.click(input);
    await user.type(input, '10');
    expect(input).toHaveValue(10);
    expect((input as HTMLInputElement).value).toBe('10');

    // An intentional zero must still be accepted.
    await user.clear(input);
    await user.type(input, '0');
    expect(input).toHaveValue(0);

    await user.click(screen.getByTestId('save-settings'));
    await waitFor(() => expect(base.onSave).toHaveBeenCalledTimes(1));
    const actions = vi.mocked(base.onSave).mock.calls[0][1];
    expect(
      actions.find((action) => action.id === 'abre-regalo')?.weights.conquest,
    ).toBe(0);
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

  it('hides the weight editor and states the uniform fallback when phases are off', async () => {
    const user = userEvent.setup();
    render(
      <ControlPanel
        {...props({ config: { ...DEFAULT_CONFIG, phasesEnabled: false } })}
      />,
    );
    expect(
      screen.getByText(/sorteo uniforme entre las acciones activas/),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId('open-action-cambia-regalo'));
    const detail = screen.getByTestId('action-detail-cambia-regalo');
    expect(
      within(detail).queryByLabelText(
        'Peso de descubrimiento de Cambia tu regalo',
      ),
    ).not.toBeInTheDocument();
    expect(within(detail).getByText(/sorteo es uniforme/)).toBeInTheDocument();
  });

  it('shows the fixed effect and locks the type of effect-bearing actions', async () => {
    const user = userEvent.setup();
    render(<ControlPanel {...props()} />);
    await user.click(screen.getByTestId('open-action-congelado'));
    const detail = screen.getByTestId('action-detail-congelado');
    expect(within(detail).getByTestId('effect-congelado')).toHaveValue('Congela');
    expect(within(detail).getByLabelText('Tipo')).toBeDisabled();
  });
});
