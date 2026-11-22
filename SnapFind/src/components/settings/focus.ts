//! Deep-link focus for settings rows: the hub can open a section window and
//! point it at one control (`openSettingsWindow(kind, { focusId })`). An
//! already-open window receives `settings://focus` and scrolls to the row.

import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';

import { SETTINGS_FOCUS_EVENT } from '@/tauri/settings-windows';

const FLASH_CLASSES = [
  'ring-2',
  'ring-sf-accent',
  'ring-offset-2',
  'ring-offset-sf-canvas',
];

export function focusSettingRow(focusId: string | null | undefined): void {
  if (!focusId || typeof document === 'undefined') return;
  const selector = `[data-focus-id="${focusId.replace(/"/g, '\\"')}"]`;
  const row = document.querySelector<HTMLElement>(selector);
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.focus({ preventScroll: true });
  row.classList.add(...FLASH_CLASSES);
  window.setTimeout(() => row.classList.remove(...FLASH_CLASSES), 1600);
}

/** Handle the initial route focus target and later focus requests. */
export function useFocusRequests(initialFocusId?: string | null): void {
  useEffect(() => {
    if (!initialFocusId) return;
    const timer = window.setTimeout(
      () => focusSettingRow(initialFocusId),
      150,
    );
    return () => window.clearTimeout(timer);
  }, [initialFocusId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    try {
      void listen<{ focusId: string }>(SETTINGS_FOCUS_EVENT, ({ payload }) => {
        focusSettingRow(payload?.focusId);
      })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => undefined);
    } catch {
      // No Tauri runtime (browser/tests) — nothing to listen for.
    }
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}