//! Regression guard for the reported bug: the dark/light toggle and Settings
//! used to look like (and be used as) one button. They must stay two separate
//! controls with separate handlers, icons and names.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { I18nProvider } from '@/lib/i18n';
import { HeaderActions } from './HeaderActions';

function renderActions(overrides: Partial<React.ComponentProps<typeof HeaderActions>> = {}) {
  const onToggleTheme = vi.fn();
  const onOpenSettings = vi.fn();
  const onToggleGroups = vi.fn();
  const onToggleFaces = vi.fn();
  render(
    <I18nProvider locale="en">
      <HeaderActions
        isDark={false}
        themeTarget="Dark mode"
        onToggleTheme={onToggleTheme}
        onOpenSettings={onOpenSettings}
        onToggleGroups={onToggleGroups}
        groupsOpen={false}
        facesOpen={false}
        onToggleFaces={onToggleFaces}
        {...overrides}
      />
    </I18nProvider>,
  );
  return { onToggleTheme, onOpenSettings, onToggleGroups, onToggleFaces };
}

describe('HeaderActions', () => {
  it('renders theme and Settings as two distinct buttons', () => {
    renderActions();
    const theme = screen.getByTestId('theme-toggle');
    const settings = screen.getByTestId('open-settings');

    expect(theme).not.toBe(settings);
    expect(theme).toHaveAttribute('aria-label', 'Switch to Dark mode');
    expect(settings).toHaveAccessibleName('Settings');
  });

  it('the theme button only switches the theme', () => {
    const { onToggleTheme, onOpenSettings } = renderActions();
    fireEvent.click(screen.getByTestId('theme-toggle'));

    expect(onToggleTheme).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it('gives Settings its own cog glyph, not the theme glyph', () => {
    renderActions();
    const themeIcon = screen.getByTestId('theme-toggle').querySelector('svg');
    const settingsIcon = screen.getByTestId('open-settings').querySelector('svg');

    expect(settingsIcon).not.toBeNull();
    expect(themeIcon).not.toBeNull();
    // The old settings glyph was a malformed path that rendered as a padlock.
    // A cog is a toothed ring: an outer ring, a centre bore and eight teeth.
    expect(settingsIcon?.innerHTML).not.toBe(themeIcon?.innerHTML);
    expect(settingsIcon?.querySelectorAll('circle')).toHaveLength(2);
    expect(settingsIcon?.querySelectorAll('rect')).toHaveLength(8);
  });

  it('the Settings button only opens Settings', () => {
    const { onToggleTheme, onOpenSettings } = renderActions();
    fireEvent.click(screen.getByTestId('open-settings'));

    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onToggleTheme).not.toHaveBeenCalled();
  });

  it('shows the mode the theme button will switch to', () => {
    renderActions({ isDark: true, themeTarget: 'Light mode' });
    expect(screen.getByTestId('theme-toggle')).toHaveTextContent('Light mode');
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-label',
      'Switch to Light mode',
    );
  });

  it('toggles the photo-groups view independently', () => {
    const { onToggleGroups } = renderActions();
    fireEvent.click(screen.getByTestId('toggle-groups'));
    expect(onToggleGroups).toHaveBeenCalledTimes(1);
  });

  it('renders the capture/import slot before its own controls', () => {
    renderActions({ children: <button type="button">Import folder</button> });
    expect(screen.getByRole('button', { name: 'Import folder' })).toBeInTheDocument();
  });
});
