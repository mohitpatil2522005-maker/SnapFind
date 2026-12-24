//! Root for every window: the same SPA bundle boots in the main library window
//! and in every settings webview, so this root mounts the i18n provider
//! everywhere (keeps `<html lang dir>` in sync and persists locale changes
//! cross-window) and routes settings windows through `SettingsWindowHost`.

import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { I18nProvider } from '@/lib/i18n';
import { usePersistedLocale } from '@/state/i18n';
import { currentSettingsKind } from '@/tauri/settings-windows';
import { SettingsWindowHost } from '@/components/settings/SettingsWindowHost';
import { AuthProvider, useAuth } from '@/components/auth/AuthProvider';
import { AuthGate } from '@/components/auth/AuthGate';
import { AppLockGate } from '@/components/auth/AppLockGate';
import { OnboardingFlow } from '@/components/onboarding/OnboardingFlow';
import { getSettings } from '@/tauri/commands';
import { settings as settingsStore } from '@/state/settings';
import { UpgradeDialog } from '@/components/billing/UpgradeDialog';
import { initCrashReporting, track } from '@/lib/telemetry';
import './styles/global.css';

// Opt-in local telemetry/crash capture (settings-gated in Rust; no-op when
// disabled, which is the default).
initCrashReporting();
track('app_started');

/**
 * First-run onboarding overlay (main window only, after the auth gate
 * unlocks). Completion lives in the settings table; the store subscription
 * lets Settings → About replay it without a restart.
 */
function OnboardingGate({ enabled }: { enabled: boolean }) {
  const { status } = useAuth();
  const storeCompleted = settingsStore.onboarding_completed.get();
  const [storedCompleted, setStoredCompleted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!enabled || (status !== 'unlocked' && status !== 'local_only')) return;
    let alive = true;
    void getSettings()
      .then((saved) => {
        if (alive) setStoredCompleted(saved['onboarding_completed'] === 'true');
      })
      .catch(() => {
        if (alive) setStoredCompleted(false);
      });
    return () => {
      alive = false;
    };
  }, [enabled, status]);

  useEffect(() => {
    if (storeCompleted === 'true') setStoredCompleted(true);
    if (storeCompleted === 'false') setStoredCompleted(false);
  }, [storeCompleted]);

  if (!enabled || storedCompleted !== false) return null;
  if (status !== 'unlocked' && status !== 'local_only') return null;
  return <OnboardingFlow onCompleted={() => setStoredCompleted(true)} />;
}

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
        <AppLockGate enabled={settingsKind === null}>
          <AuthGate>{settingsKind !== null ? <SettingsWindowHost /> : <App />}</AuthGate>
        </AppLockGate>
        <UpgradeDialog />
        <OnboardingGate enabled={settingsKind === null} />
      </AuthProvider>
    </I18nProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
