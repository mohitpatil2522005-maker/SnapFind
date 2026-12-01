//! Hash/label router for the settings SPA (docs/settings-windows-plan.md §3):
//! the settings window boots this bundle; the host decides what to render from
//! `location.hash` (`#/settings/<section>[/<focusId>]`), falling back to the
//! webview label (`settings` → hub, `settings-<section>` → section). Unknown
//! or missing routes render the hub.
//!
//! Sections are routes, not windows: the library window asks an already-open
//! settings window to switch section through `settings://navigate`, and the
//! host keeps the OS title in step with the route. Windows mount their own
//! `I18nProvider` (see `main.tsx`) so every open window flips language together.

import { useEffect, useState } from 'react';

import {
  listenSettingsNavigate,
  parseSettingsRoute,
  setCurrentSettingsTitle,
  type SettingsRoute,
} from '@/tauri/settings-windows';
import { loadSettings } from '@/state/settings';
import { HubWindow } from './windows/HubWindow';
import { GeneralWindow } from './windows/GeneralWindow';
import { FoldersWindow } from './windows/FoldersWindow';
import { VisualSearchWindow } from './windows/VisualSearchWindow';
import { MeaningSearchWindow } from './windows/MeaningSearchWindow';
import { FaceSearchWindow } from './windows/FaceSearchWindow';
import { IndexingWindow } from './windows/IndexingWindow';
import { LanguageWindow } from './windows/LanguageWindow';
import { AboutWindow } from './windows/AboutWindow';
import { AdvancedWindow } from './windows/AdvancedWindow';
import { AccountWindow } from './windows/AccountWindow';

function SectionRouter({ route }: { route: SettingsRoute }) {
  switch (route.kind) {
    case 'general':
      return <GeneralWindow focusId={route.focusId ?? null} />;
    case 'folders':
      return <FoldersWindow focusId={route.focusId ?? null} />;
    case 'visual':
      return <VisualSearchWindow focusId={route.focusId ?? null} />;
    case 'meaning':
      return <MeaningSearchWindow focusId={route.focusId ?? null} />;
    case 'faces':
      return <FaceSearchWindow focusId={route.focusId ?? null} />;
    case 'indexing':
      return <IndexingWindow focusId={route.focusId ?? null} />;
    case 'language':
      return <LanguageWindow focusId={route.focusId ?? null} />;
    case 'about':
      return <AboutWindow focusId={route.focusId ?? null} />;
    case 'advanced':
      return <AdvancedWindow focusId={route.focusId ?? null} />;
    case 'account':
      return <AccountWindow focusId={route.focusId ?? null} />;
    case 'hub':
      return <HubWindow />;
  }
}

export function SettingsWindowHost() {
  const [route, setRoute] = useState<SettingsRoute | null>(() =>
    parseSettingsRoute(window.location.hash),
  );

  useEffect(() => {
    // Hydrate settings once on mount (hub + sections both need them).
    void loadSettings();
    const onHashChange = () => {
      setRoute(parseSettingsRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);

    // The library window can ask this window to show another section instead of
    // opening a second settings window.
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSettingsNavigate((hash) => {
      if (window.location.hash !== hash) window.location.hash = hash;
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Taskbar/Alt-Tab name follows the visible section ("SnapFind Settings - …").
  useEffect(() => {
    void setCurrentSettingsTitle(route?.kind ?? 'hub');
  }, [route?.kind]);

  if (route) return <SectionRouter route={route} />;
  return <HubWindow />;
}
