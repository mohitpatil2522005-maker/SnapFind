//! Theme hook: applies/removes the `dark` class on the document root based on
//! the persisted `theme` setting (`system` | `light` | `dark`). Writes changes
//! back to the settings store and backend.
//!
//! `system` follows `prefers-color-scheme` and updates when the OS preference
//! changes. `toggleTheme()` cycles light → dark → light (system respects the
//! current resolved preference).

import { useCallback, useEffect, useState } from 'react';

import { settings, loadSettings } from '@/state/settings';
import { setSetting } from '@/tauri/commands';

export type Theme = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const THEMES: ReadonlyArray<Theme> = ['system', 'light', 'dark'];

function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && THEMES.includes(value as Theme);
}

function resolvedFor(theme: Theme): ResolvedTheme {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme === 'dark' ? 'dark' : 'light';
}

function applyResolved(resolved: ResolvedTheme): void {
  if (resolved === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>('system');
  const [resolved, setResolved] = useState<ResolvedTheme>('light');

  const applyTheme = useCallback((next: Theme) => {
    const target = resolvedFor(next);
    setResolved(target);
    applyResolved(target);
  }, []);

  // Hydrate from the backend, then apply. Idempotent if called elsewhere.
  useEffect(() => {
    void (async () => {
      await loadSettings();
      const stored = settings.theme.get();
      if (isTheme(stored)) {
        setThemeState(stored);
      }
      applyTheme(isTheme(stored) ? stored : 'system');
    })();
  }, [applyTheme]);

  // Follow OS preference changes while in `system` mode.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (theme === 'system') {
        applyTheme('system');
      }
    };
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [theme, applyTheme]);

  const setTheme = useCallback(
    (next: Theme) => {
      setThemeState(next);
      settings.theme.set(next);
      void setSetting('theme', next).catch(() => undefined);
      applyTheme(next);
    },
    [applyTheme],
  );

  const toggleTheme = useCallback(() => {
    const next: Theme = resolved === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }, [resolved, setTheme]);

  return { theme, resolved, setTheme, toggleTheme };
}
