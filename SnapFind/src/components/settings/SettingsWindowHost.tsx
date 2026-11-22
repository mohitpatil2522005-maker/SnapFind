//! Routes the current webview to the right settings window component. The same
//! SPA bundle boots in every Tauri window, and `SettingsWindowHost` picks the
//! surface this webview shows: nothing on the main library window, or the hub /
//! section window otherwise. Routing resolves from `location.hash` first
//! (`#/settings/<section>`), then falls back to the webview label. Outside
//! Tauri (browser/tests) `openSettingsWindow` navigates in-page via the hash,
//! so a `hashchange` listener re-resolves the route as it changes.

import { useEffect, useState } from 'react';

import {
  currentSettingsKind,
  parseSettingsRoute,
  type SettingsRoute,
} from '@/tauri/settings-windows';

import { AboutWindow } from './windows/AboutWindow';
import { AiRankingWindow } from './windows/AiRankingWindow';
import { FoldersWindow } from './windows/FoldersWindow';
import { GeneralWindow } from './windows/GeneralWindow';
import { HubWindow } from './windows/HubWindow';
import { IndexingWindow } from './windows/IndexingWindow';
import { LanguageWindow } from './windows/LanguageWindow';
import { MeaningSearchWindow } from './windows/MeaningSearchWindow';
import { VisualSearchWindow } from './windows/VisualSearchWindow';

function resolveRoute(): SettingsRoute | null {
  const kind = currentSettingsKind();
  if (kind === null) return null;
  return parseSettingsRoute(window.location.hash) ?? { kind };
}

export function SettingsWindowHost() {
  const [route, setRoute] = useState<SettingsRoute | null>(resolveRoute);

  useEffect(() => {
    const onHashChange = () => setRoute(resolveRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const kind = route?.kind;
  if (kind === undefined) return null;

  const focusId = route?.focusId;

  switch (kind) {
    case 'hub':
      return <HubWindow />;
    case 'general':
      return <GeneralWindow focusId={focusId} />;
    case 'folders':
      return <FoldersWindow focusId={focusId} />;
    case 'visual':
      return <VisualSearchWindow focusId={focusId} />;
    case 'meaning':
      return <MeaningSearchWindow focusId={focusId} />;
    case 'ai':
      return <AiRankingWindow focusId={focusId} />;
    case 'indexing':
      return <IndexingWindow focusId={focusId} />;
    case 'language':
      return <LanguageWindow focusId={focusId} />;
    case 'about':
      return <AboutWindow focusId={focusId} />;
  }
}
