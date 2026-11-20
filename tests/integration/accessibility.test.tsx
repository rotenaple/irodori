import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import axe from 'axe-core';
import { ColorPickerModal } from '../../components/ColorPickerModal';
import { TintModal } from '../../components/TintModal';

async function expectNoWcagViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    },
    rules: {
      // jsdom has no layout/paint engine, so contrast cannot be evaluated.
      'color-contrast': { enabled: false },
    },
  });

  expect(results.violations).toEqual([]);
}

describe('modal accessibility', () => {
  it('has no WCAG violations in the color picker', async () => {
    const { container } = render(
      <ColorPickerModal
        currentHex="#ff0000"
        onChange={vi.fn()}
        onClose={vi.fn()}
        title="Source color"
        mode="spectrum"
      />
    );

    await expectNoWcagViolations(container);
  });

  it('has no WCAG violations in the tint modal', async () => {
    const { container } = render(
      <TintModal
        groupId="group-1"
        baseHue={0}
        currentSettings={undefined}
        colorMembers={[]}
        onChange={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await expectNoWcagViolations(container);
  });
});
