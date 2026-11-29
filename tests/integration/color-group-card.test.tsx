import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ColorGroupCard,
  type ColorGroupCardActions,
} from '../../components/ColorGroupCard';
import type { ColorGroup, ColorInstance } from '../../types';

const red: ColorInstance = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 };
const darkRed: ColorInstance = { hex: '#aa0000', rgb: { r: 170, g: 0, b: 0 }, count: 2 };
const blue: ColorInstance = { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 };

const groupA: ColorGroup = {
  id: 'a',
  members: [red, darkRed],
  totalCount: 12,
  representativeHex: '#ff0000',
  baseHue: 0,
};
const groupB: ColorGroup = {
  id: 'b',
  members: [blue],
  totalCount: 8,
  representativeHex: '#0000ff',
  baseHue: 240,
};

function makeActions(): ColorGroupCardActions {
  return {
    onEditTarget: vi.fn(),
    onMergeGroups: vi.fn(),
    onMoveColor: vi.fn(),
    onMoveFeature: vi.fn(),
    onSelectFeature: vi.fn(),
    onHoverFeature: vi.fn(),
    onRemoveManualLayer: vi.fn(),
    onMobileViewToggle: vi.fn(),
    onOpenTint: vi.fn(),
    onToggleEnabled: vi.fn(),
    onCreateSupergroup: vi.fn(),
    onAddToSupergroup: vi.fn(),
    onUngroup: vi.fn(),
  };
}

function Harness({ actions }: { actions: ColorGroupCardActions }) {
  const [groupPopup, setGroupPopup] = useState<string | null>(null);
  const [subPopup, setSubPopup] = useState<{ groupId: string; colorHex: string } | null>(null);

  return (
    <ColorGroupCard
      group={groupA}
      isSupergroupMember={false}
      enabledGroups={new Set(['a', 'b'])}
      hoveredGroupId={null}
      setHoveredGroupId={vi.fn()}
      selectedInGroup={{ a: '#ff0000', b: '#0000ff' }}
      colorOverrides={{}}
      tintOverrides={{}}
      colorGroups={[groupA, groupB]}
      features={[]}
      image={null}
      supergroups={[]}
      totalSamples={20}
      subcolorLimit={16}
      activeTab="original"
      mobileViewTarget={null}
      draggedItem={null}
      setDraggedItem={vi.fn()}
      setHoveredColor={vi.fn()}
      activeGroupPopup={groupPopup}
      setActiveGroupPopup={setGroupPopup}
      activeSubcolorPopup={subPopup}
      setActiveSubcolorPopup={setSubPopup}
      recolorMode="palette"
      actions={actions}
    />
  );
}

describe('ColorGroupCard keyboard actions', () => {
  it('opens the group menu from the keyboard and exposes merge/create-supergroup actions', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    render(<Harness actions={actions} />);

    const trigger = screen.getByRole('button', { name: 'Group actions' });
    trigger.focus();
    await user.keyboard('{Enter}');

    const menu = screen.getByRole('menu', { name: 'Group actions' });
    expect(within(menu).getByRole('menuitem', { name: '#0000ff' })).toBeInTheDocument();

    await user.click(within(menu).getByRole('menuitem', { name: '#0000ff' }));
    expect(actions.onMergeGroups).toHaveBeenCalledWith('a', 'b');

    trigger.focus();
    await user.keyboard('{Enter}');
    const reopened = screen.getByRole('menu', { name: 'Group actions' });
    await user.click(within(reopened).getByRole('menuitem', { name: /New w\/ #0000ff/ }));
    expect(actions.onCreateSupergroup).toHaveBeenCalledWith(['a', 'b']);
  });

  it('moves a color to another group from the color action menu', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    render(<Harness actions={actions} />);

    const swatch = screen.getByRole('button', { name: 'Color #ff0000 actions' });
    await user.click(swatch);

    const menu = screen.getByRole('menu', { name: 'Actions for #ff0000' });
    await user.click(within(menu).getByRole('menuitem', { name: '#0000ff' }));
    expect(actions.onMoveColor).toHaveBeenCalledWith('#ff0000', 'a', 'b');

    await user.click(swatch);
    const reopened = screen.getByRole('menu', { name: 'Actions for #ff0000' });
    await user.click(within(reopened).getByRole('menuitem', { name: /New Group/ }));
    expect(actions.onMoveColor).toHaveBeenCalledWith('#ff0000', 'a', 'new');
  });

  it('toggles group participation via an accessible pressed button', async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    render(<Harness actions={actions} />);

    const toggle = screen.getByRole('button', { name: 'Disable a' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(toggle);
    expect(actions.onToggleEnabled).toHaveBeenCalledWith('a');
  });
});
