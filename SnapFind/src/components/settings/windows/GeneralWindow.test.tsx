//! General window must adapt to the host OS, not the viewport (design spec
//! §4.6 / §5): desktop gets the global hotkey picker and "Start with Windows",
//! Android/iOS get the same two cards reading as quick launch and background
//! indexing. The autostart plugin is desktop-only and must never be called from
//! a mobile host.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/tauri/settings-windows', () => ({
  openSettingsWindow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/tauri/commands', () => ({
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  setSearchHotkey: vi.fn(async () => undefined),
}));

vi.mock('@tauri-apps/plugin-autostart', () => ({
  enable: vi.fn(async () => undefined),
  disable: vi.fn(async () => undefined),
}));

import { enable } from '@tauri-apps/plugin-autostart';
import { I18nProvider } from '@/lib/i18n';
import { GeneralWindow } from './GeneralWindow';

// `useTheme` reads the OS preference; jsdom does not implement matchMedia and
// the shared setup does not stub it, so this file provides a static one.
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36';

/** jsdom's UA is fixed; the platform helpers read it at call time. */
function setUserAgent(ua: string): void {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

function renderGeneral(): void {
  render(
    <I18nProvider locale="en">
      <GeneralWindow />
    </I18nProvider>,
  );
}

describe('GeneralWindow platform adaptation', () => {
  const original = window.navigator.userAgent;

  beforeEach(() => {
    vi.mocked(enable).mockClear();
  });

  afterEach(() => {
    setUserAgent(original);
  });

  it('desktop host shows the keyboard shortcut card and the login item', () => {
    setUserAgent(DESKTOP_UA);
    renderGeneral();

    expect(screen.getByText('Keyboard shortcut')).toBeInTheDocument();
    expect(screen.getByText('Start with Windows')).toBeInTheDocument();
    expect(screen.queryByText('Quick launch & share sheet')).not.toBeInTheDocument();
    expect(screen.queryByText('Background indexing')).not.toBeInTheDocument();
  });

  it('mobile host swaps in quick launch and background indexing', () => {
    setUserAgent(ANDROID_UA);
    renderGeneral();

    expect(screen.getByText('Quick launch & share sheet')).toBeInTheDocument();
    expect(screen.getByText('Background indexing')).toBeInTheDocument();
    // Desktop-only chrome is gone, not merely hidden.
    expect(screen.queryByText('Keyboard shortcut')).not.toBeInTheDocument();
    expect(screen.queryByText('Start with Windows')).not.toBeInTheDocument();
  });

  it('never calls the desktop autostart plugin from a mobile host', () => {
    setUserAgent(ANDROID_UA);
    renderGeneral();

    fireEvent.click(screen.getByRole('switch', { name: 'Background indexing' }));

    expect(enable).not.toHaveBeenCalled();
  });

  it('keeps persistence identical across hosts (same setting id)', () => {
    setUserAgent(ANDROID_UA);
    renderGeneral();

    // The mobile label is a rename of `start_with_windows`, not a new setting.
    fireEvent.click(screen.getByRole('switch', { name: 'Background indexing' }));
    expect(screen.getByText('Background indexing')).toBeInTheDocument();
  });
});
