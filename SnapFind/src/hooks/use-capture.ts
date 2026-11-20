//! `useCapture` — subscribes to `filename-suggestions` / `capture-error`
//! Tauri events and exposes capture state + actions.

import { useCallback, useEffect } from 'react';
import { useSelector } from '@legendapp/state/react';
import type { UnlistenFn } from '@tauri-apps/api/event';
import {
  listenCaptureError,
  listenFilenameSuggestions,
} from '@/tauri/events';
import {
  acceptCustomName as acceptCustomNameFn,
  acceptSuggestion as acceptSuggestionFn,
  capture$,
  discardSmartCapture,
  dismissCurrent,
  loadSettings,
  startSmartCapture,
  updateSetting,
} from '@/state/capture';
import type { CaptureRequest, CaptureSettings } from '@/lib/db/types';

export interface UseCapture {
  request: CaptureRequest | null;
  showing: boolean;
  settings: CaptureSettings | null;
  error: string | null;
  acceptSuggestion: (index: number) => Promise<{ filePath: string } | null>;
  acceptCustomName: (name: string) => Promise<{ filePath: string } | null>;
  dismiss: () => void;
  startSmartCapture: (
    region?: { x: number; y: number; width: number; height: number },
  ) => Promise<CaptureRequest | null>;
  discardSmartCapture: () => Promise<void>;
  updateSetting: (key: string, value: string) => Promise<void>;
  refreshSettings: () => Promise<void>;
}

export function useCapture(): UseCapture {
  const request = useSelector(() => capture$.request.get());
  const showing = useSelector(() => capture$.showing.get());
  const settings = useSelector(() => capture$.settings.get());
  const error = useSelector(() => capture$.error.get());

  useEffect(() => {
    let cancelled = false;
    let unlistenSuggestions: UnlistenFn | undefined;
    let unlistenErrors: UnlistenFn | undefined;

    void listenFilenameSuggestions((payload) => {
      if (cancelled) return;
      capture$.request.set(payload);
      capture$.showing.set(true);
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenSuggestions = fn;
    });

    void listenCaptureError((payload) => {
      if (cancelled) return;
      capture$.error.set(payload.message);
    }).then((fn) => {
      if (cancelled) fn();
      else unlistenErrors = fn;
    });

    void loadSettings();

    return () => {
      cancelled = true;
      unlistenSuggestions?.();
      unlistenErrors?.();
    };
  }, []);

  const acceptSuggestion = useCallback(
    (index: number) => acceptSuggestionFn(index),
    [],
  );
  const acceptCustomName = useCallback(
    (name: string) => acceptCustomNameFn(name),
    [],
  );
  const dismiss = useCallback(() => dismissCurrent(), []);
  const startSmart = useCallback(
    (region?: { x: number; y: number; width: number; height: number }) =>
      startSmartCapture(region),
    [],
  );
  const discardSmart = useCallback(() => discardSmartCapture(), []);
  const updateSettingCb = useCallback(
    (key: string, value: string) => updateSetting(key, value),
    [],
  );
  const refreshSettings = useCallback(() => loadSettings(), []);

  return {
    request,
    showing,
    settings,
    error,
    acceptSuggestion,
    acceptCustomName,
    dismiss,
    startSmartCapture: startSmart,
    discardSmartCapture: discardSmart,
    updateSetting: updateSettingCb,
    refreshSettings,
  };
}