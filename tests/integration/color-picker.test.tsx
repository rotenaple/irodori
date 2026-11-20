import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColorPickerModal } from '../../components/ColorPickerModal';

function renderPicker(currentHex = '#ff0000') {
  const onChange = vi.fn();
  const onClose = vi.fn();
  render(
    <ColorPickerModal
      currentHex={currentHex}
      onChange={onChange}
      onClose={onClose}
      title="Test"
      mode="spectrum"
    />
  );
  return { onChange, onClose };
}

describe('ColorPickerModal', () => {
  it('lets the user type a hex value character by character and applies it', async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker();

    const hexInput = screen.getByLabelText('Hex color');
    await user.clear(hexInput);
    await user.type(hexInput, '0f0');
    await user.keyboard('{Enter}');

    expect(hexInput).toHaveValue('#00FF00');
    await user.click(screen.getByRole('button', { name: /apply color/i }));
    expect(onChange).toHaveBeenCalledWith('#00ff00');
  });

  it('keeps RGB and HSL in sync when switching modes', async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker('#ff0000');

    await user.click(screen.getByRole('button', { name: 'HSL' }));
    const hue = screen.getByRole('spinbutton', { name: 'Hue' });
    await user.clear(hue);
    await user.type(hue, '240');

    await user.click(screen.getByRole('button', { name: 'RGB' }));
    expect(screen.getByRole('spinbutton', { name: 'R channel' })).toHaveValue(0);
    expect(screen.getByRole('spinbutton', { name: 'G channel' })).toHaveValue(0);
    expect(screen.getByRole('spinbutton', { name: 'B channel' })).toHaveValue(255);

    await user.click(screen.getByRole('button', { name: /apply color/i }));
    expect(onChange).toHaveBeenCalledWith('#0000ff');
  });

  it('reverts an invalid hex draft instead of silently keeping it', async () => {
    const user = userEvent.setup();
    renderPicker('#ff0000');

    const hexInput = screen.getByLabelText('Hex color');
    await user.clear(hexInput);
    await user.type(hexInput, 'not-a-color');
    await user.tab();

    expect(hexInput).toHaveValue('#FF0000');
  });
});
