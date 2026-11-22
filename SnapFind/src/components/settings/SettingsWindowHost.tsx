//! Hash/label router for the settings SPA (docs/settings-windows-plan.md §3):
//! every window boots this bundle; the host decides what to render from
//! `location.hash` (`#/settings/<section>[/<focusId>]`), falling back to the
//! webview label (`settings` → hub, `settings-<section>` → section). Unknown
//! or missing routes render the hub. Windows mount their own `I18nProvider`
//! (see `main.tsx`) so every open window flips language together.

import { useEffect, useState } from 'react';

import { parseSettingsRoute, type SettingsRoute } from '@/tauri/settings-windows';
import { loadSettings } from '@/state/settings';
import { HubWindow } from './windows/HubWindow';
import { GeneralWindow } from './windows/GeneralWindow';
import { FoldersWindow } from './windows/FoldersWindow';
import { VisualSearchWindow } from './windows/VisualSearchWindow';
import { MeaningSearchWindow } from './windows/MeaningSearchWindow';
import { IndexingWindow } from './windows/IndexingWindow';
import { LanguageWindow } from './windows/LanguageWindow';
import { AboutWindow } from './windows/AboutWindow';
import { AiRankingWindow } from './windows/AiRankingWindow';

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
    case 'indexing':
      return <IndexingWindow focusId={route.focusId ?? null} />;
    case 'language':
      return <LanguageWindow focusId={route.focusId ?? null} />;
    case 'about':
      return <AboutWindow focusId={route.focusId ?? null} />;
    case 'ai':
      return <AiRankingWindow focusId={route.focusId ?? null} />;
    case 'hub':
      return <HubWindow />;
  }
}

export function SettingsWindowHost() {
  const [route, setRoute] = useState<SettingsRoute | null>(() =>
    parseSettingsRoute(window.location.hash),
  );

  useEffect(() => {
    // Hydrate settings once on mount (hub + section windows both need them).
    void loadSettings();
    const onHashChange = () => {
      setRoute(parseSettingsRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (route) return <SectionRouter route={route} />;
  return <HubWindow />;
}
