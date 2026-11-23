//! Tests for the `useTheme` hook: light/dark/system switching and `dark` class
//! application on the document root.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('@/state/settings', () => ({
  settings: {
    theme: { get: vi.fn(() => 'system'), set: vi.fn() },
  },
  loadSettings: vi.fn(async () => undefined),
}));

vi.mock('@/tauri/commands', () => ({
  setSetting: vi.fn(async () => undefined),
}));

import { useTheme } from './use-theme';
import { settings } from '@/state/settings';
import { setSetting } from '@/tauri/commands';

const mockSettings = vi.mocked(settings);
const mockSetSetting = vi.mocked(setSetting);

const matchMediaMock = vi.fn((_query: string) => ({
  matches: matchMediaMock.matches,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
})) as unknown as ReturnType<typeof window.matchMedia> & { matches: boolean };
matchMediaMock.matches = false;

Object.defineProperty(window, 'matchMedia', { writable: true, value: matchMediaMock });

function removeDark() {
  document.documentElement.classList.remove('dark');
}

beforeEach(() => {
  vi.clearAllMocks();
  removeDark();
  matchMediaMock.matches = false;
  (mockSettings.theme.get as unknown as { mockReturnValue: (v: unknown) => void }).mockReturnValue(
    'system',
  );
});

afterEach(() => {
  removeDark();
});

async function renderTheme() {
  const result = renderHook(() => useTheme());
  // Let the async hydration effect run and flush React state updates.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
}

describe('useTheme', () => {
  it('starts in light mode and applies no dark class by default', async () => {
    const { result } = await renderTheme();
    expect(result.current.theme).toBe('system');
    expect(result.current.resolved).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('applies dark class when set to dark', async () => {
    const { result } = await renderTheme();
    act(() => {
      result.current.setTheme('dark');
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(result.current.resolved).toBe('dark');
    expect(mockSetSetting).toHaveBeenCalledWith('theme', 'dark');
  });

  it('removes dark class when set back to light', async () => {
    const { result } = await renderTheme();
    act(() => {
      result.current.setTheme('dark');
    });
    act(() => {
      result.current.setTheme('light');
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(result.current.resolved).toBe('light');
  });

  it('toggles between light and dark', async () => {
    const { result } = await renderTheme();
    expect(result.current.resolved).toBe('light');

    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('follows system preference in system mode', async () => {
    matchMediaMock.matches = true;
    const { result } = await renderTheme();
    expect(result.current.resolved).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('hydrates theme from the settings store', async () => {
    (
      mockSettings.theme.get as unknown as { mockReturnValue: (v: unknown) => void }
    ).mockReturnValue('dark');
    const { result } = await renderTheme();
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
