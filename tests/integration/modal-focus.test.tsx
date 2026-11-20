import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColorPickerModal } from '../../components/ColorPickerModal';
import { TintModal } from '../../components/TintModal';

function PickerHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open picker</button>
      {open && (
        <ColorPickerModal
          currentHex="#ff0000"
          onChange={vi.fn()}
          onClose={() => setOpen(false)}
          title="Source color"
          mode="spectrum"
        />
      )}
    </>
  );
}

function TintHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open tint</button>
      {open && (
        <TintModal
          groupId="group-1"
          baseHue={0}
          currentSettings={undefined}
          colorMembers={[]}
          onChange={vi.fn()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

describe('modal focus behavior', () => {
  it('focuses the picker hex field, traps Tab, and restores trigger focus on Escape', async () => {
    const user = userEvent.setup();
    render(<PickerHarness />);

    const trigger = screen.getByRole('button', { name: 'Open picker' });
    await user.click(trigger);

    const hex = screen.getByLabelText('Hex color');
    await waitFor(() => expect(hex).toHaveFocus());

    const dialog = screen.getByRole('dialog');
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )
    );
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    await user.tab();
    expect(first).toHaveFocus();

    first.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('focuses the tint hue field, closes on Escape, and restores trigger focus', async () => {
    const user = userEvent.setup();
    render(<TintHarness />);

    const trigger = screen.getByRole('button', { name: 'Open tint' });
    await user.click(trigger);

    const hue = screen.getByRole('spinbutton', { name: 'Hue' });
    await waitFor(() => expect(hue).toHaveFocus());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
