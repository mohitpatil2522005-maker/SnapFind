//! `useCapture` — reactive smart-capture state + event subscriptions.
//!
//! Subscribes to `filename-suggestions` (watch-origin toasts) and
//! `capture-error` events from the backend, with the cancelled/unlisten
//! cleanup pattern used by `use-ocr.ts`.

import { useCallback, useEffect, useMemo } from 'react';
import { useSelector } from '@legendapp/state/react';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { listenCaptureError, listenFilenameSuggestions } from '@/tauri/events';
import {
  apply,
  capture$,
  captureNow as storeCaptureNow,
  dismiss,
  discardSmart,
  enqueueSuggestion,
  loadSettings,
  refreshSettings,
  saveSmart,
  setCaptureError,
} from '@/state/capture';
import type { CaptureRequest, CaptureSettings, ImageRecord } from '@/lib/db/types';

export interface UseCapture {
  pending: CaptureRequest[];
  smart: CaptureRequest | null;
  error: string | null;
  settings: CaptureSettings | null;
  settingsLoading: boolean;
  dismiss: (id: string) => Promise<void>;
  apply: (id: string, name: string) => Promise<ImageRecord>;
  saveSmart: (id: string, name: string) => Promise<ImageRecord>;
  discardSmart: (id: string) => Promise<void>;
  captureNow: () => Promise<CaptureRequest>;
  refreshSettings: () => Promise<void>;
}

export function useCapture(): UseCapture {
  const pending = useSelector(() => capture$.pending.get());
  const smart = useSelector(() => capture$.smart.get());
  const error = useSelector(() => capture$.error.get());
  const settings = useSelector(() => capture$.settings.get());
  const settingsLoading = useSelector(() => capture$.settingsLoading.get());

  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];
    let cancelled = false;
    const register = (promise: Promise<UnlistenFn>): void => {
      void promise.then((fn) => {
        if (cancelled) fn();
        else unlisteners.push(fn);
      });
    };
    register(
      listenFilenameSuggestions((payload) => {
        enqueueSuggestion(payload);
      }),
    );
    register(
      listenCaptureError((payload) => {
        setCaptureError(payload);
      }),
    );
    void loadSettings();
    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
    };
  }, []);

  const dismissCb = useCallback((id: string) => dismiss(id), []);
  const applyCb = useCallback((id: string, name: string) => apply(id, name), []);
  const saveSmartCb = useCallback((id: string, name: string) => saveSmart(id, name), []);
  const discardSmartCb = useCallback((id: string) => discardSmart(id), []);
  const captureNowCb = useCallback(() => storeCaptureNow(), []);
  const refreshSettingsCb = useCallback(() => refreshSettings(), []);

  // Memoized so consumers depending on the whole object (e.g. App's tray
  // listener effect) do not re-subscribe on every render.
  return useMemo(
    () => ({
      pending,
      smart,
      error,
      settings,
      settingsLoading,
      dismiss: dismissCb,
      apply: applyCb,
      saveSmart: saveSmartCb,
      discardSmart: discardSmartCb,
      captureNow: captureNowCb,
      refreshSettings: refreshSettingsCb,
    }),
    [
      pending,
      smart,
      error,
      settings,
      settingsLoading,
      dismissCb,
      applyCb,
      saveSmartCb,
      discardSmartCb,
      captureNowCb,
      refreshSettingsCb,
    ],
  );
}
