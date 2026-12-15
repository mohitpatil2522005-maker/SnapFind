//! Root for every window: the same SPA bundle boots in the main library window
//! and in every settings webview, so this root mounts the i18n provider
//! everywhere (keeps `<html lang dir>` in sync and persists locale changes
//! cross-window) and routes settings windows through `SettingsWindowHost`.

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { I18nProvider } from '@/lib/i18n';
import { usePersistedLocale } from '@/state/i18n';
import { currentSettingsKind } from '@/tauri/settings-windows';
import { SettingsWindowHost } from '@/components/settings/SettingsWindowHost';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { AuthGate } from '@/components/auth/AuthGate';
import { UpgradeDialog } from '@/components/billing/UpgradeDialog';
import { initCrashReporting, track } from '@/lib/telemetry';
import './styles/global.css';

// Opt-in local telemetry/crash capture (settings-gated in Rust; no-op when
// disabled, which is the default).
initCrashReporting();
track('app_started');

function Root() {
  const persisted = usePersistedLocale();
  const settingsKind = currentSettingsKind();

  return (
    <I18nProvider
      locale={persisted.language}
      region={persisted.region}
      onChange={(next) => {
        if (next.locale !== persisted.language) {
          persisted.onLanguageChange(next.locale);
        }
        if ((next.region ?? '') !== (persisted.region ?? '')) {
          persisted.onRegionChange(next.region);
        }
      }}
    >
      <AuthProvider>
        <AuthGate>{settingsKind !== null ? <SettingsWindowHost /> : <App />}</AuthGate>
        <UpgradeDialog />
      </AuthProvider>
    </I18nProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
