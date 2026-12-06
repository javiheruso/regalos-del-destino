import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '../../src/ui/components/Modal';

function body() {
  return (
    <div>
      <button type="button">Uno</button>
      <button type="button">Dos</button>
    </div>
  );
}

describe('Modal accessibility', () => {
  it('focuses the first control and closes with Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal title="Ajustes" onClose={onClose}>
        {body()}
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(
      <Modal title="Ajustes" onClose={() => undefined}>
        {body()}
      </Modal>,
    );
    const close = screen.getByRole('button', { name: 'Cerrar' });
    const first = screen.getByRole('button', { name: 'Uno' });
    const last = screen.getByRole('button', { name: 'Dos' });

    last.focus();
    await user.tab();
    expect(close).toHaveFocus();

    close.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    first.focus();
    await user.tab();
    expect(last).toHaveFocus();
  });

  it('does not close on Escape when dismissal is not allowed', async () => {
    const user = userEvent.setup();
    render(<Modal title="Partida recuperable">{body()}</Modal>);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('uses unique title ids per instance', () => {
    render(
      <div>
        <Modal title="Uno">a</Modal>
        <Modal title="Dos">b</Modal>
      </div>,
    );
    const ids = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.id);
    expect(new Set(ids).size).toBe(2);
  });
});
