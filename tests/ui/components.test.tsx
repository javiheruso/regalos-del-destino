import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecoveryDialog } from '../../src/ui/screens/RecoveryDialog';
import { Roller } from '../../src/ui/components/Roller';

describe('RecoveryDialog', () => {
  const base = {
    round: 2,
    players: 8,
    confirmedTurns: 10,
    savedAt: 1_700_000_000_000,
    onResume: vi.fn(),
    onDiscard: vi.fn(),
  };

  it('shows the recovered progress and loads on demand', async () => {
    const user = userEvent.setup();
    render(<RecoveryDialog {...base} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('Partida recuperable');
    expect(screen.getByText('2/8')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.queryByText('Jugador')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('recover-resume'));
    expect(base.onResume).toHaveBeenCalledTimes(1);
    expect(base.onDiscard).not.toHaveBeenCalled();
  });

  it('can discard the snapshot', async () => {
    const user = userEvent.setup();
    render(<RecoveryDialog {...base} />);
    await user.click(screen.getByTestId('recover-discard'));
    expect(base.onDiscard).toHaveBeenCalledTimes(1);
  });
});

describe('Roller fallbacks', () => {
  it('shows the action name when no image is available', () => {
    render(
      <Roller
        spinning={false}
        resultName="Abre tu regalo"
        resultImage={null}
        items={[]}
        spinDurationMs={5000}
      />,
    );
    expect(screen.getByTestId('result-name')).toHaveTextContent('Abre tu regalo');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('renders the result image as decorative so the caption announces it once', () => {
    const { container } = render(
      <Roller
        spinning={false}
        resultName="Abre tu regalo"
        resultImage="/media/images/actions/abre-regalo.webp"
        items={[]}
        spinDurationMs={5000}
      />,
    );
    const image = container.querySelector('.roller__card--result img');
    expect(image).toHaveAttribute(
      'src',
      '/media/images/actions/abre-regalo.webp',
    );
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('aria-hidden', 'true');
    // A decorative image has no accessible img role; the caption carries the name.
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByTestId('result-name')).toHaveTextContent('Abre tu regalo');
  });

  it('shows the result description when provided', () => {
    render(
      <Roller
        spinning={false}
        resultName="Abre tu regalo"
        resultImage={null}
        resultDescription="Descubre lo que tienes entre manos."
        items={[]}
        spinDurationMs={5000}
      />,
    );
    expect(
      screen.getByText('Descubre lo que tienes entre manos.'),
    ).toBeInTheDocument();
  });

  it('renders a decorative strip while spinning and no result name', () => {
    render(
      <Roller
        spinning
        resultName="Abre tu regalo"
        resultImage="/x.webp"
        items={[{ id: 'a', name: 'A', imageUrl: null }]}
        spinDurationMs={1000}
      />,
    );
    expect(screen.getByTestId('roller-strip')).toBeInTheDocument();
    expect(screen.queryByTestId('result-name')).not.toBeInTheDocument();
  });

  it('orders the spinning strip so it ends on the preselected action', () => {
    render(
      <Roller
        spinning
        resultName={null}
        resultImage={null}
        resultId="b"
        items={[
          { id: 'a', name: 'A', imageUrl: null },
          { id: 'b', name: 'B', imageUrl: null },
          { id: 'c', name: 'C', imageUrl: null },
        ]}
        spinDurationMs={1000}
      />,
    );
    const cards = screen.getAllByTestId('roller-card');
    // The strip is repeated three times and the roll ends at translateY(0),
    // so the first card is the one left in the viewport.
    expect(cards).toHaveLength(9);
    expect(cards[0]).toHaveAttribute('data-action-id', 'b');
  });
});
