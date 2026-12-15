import { useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { AuthNotConfiguredError, startOAuth, type OAuthProvider } from '@/lib/supabase';

export function LoginScreen() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // OAuth leaves via the system browser and returns on the snapfind://
  // deep link (see lib/auth-deeplink.ts); the webview never navigates away.
  const login = async (provider: OAuthProvider) => {
    setBusy(true);
    setError(null);
    try {
      await startOAuth(provider);
    } catch (err) {
      setError(
        err instanceof AuthNotConfiguredError ? err.message : t('share.signInFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-6">
      <h1 className="text-xl font-semibold">{t('share.signInTitle')}</h1>
      <p className="text-sm text-gray-500">{t('share.trialNote')}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
      <button
        className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void login('google')}
      >
        {t('auth.oauthGoogle')}
      </button>
      <button
        className="rounded bg-gray-800 px-4 py-2 text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void login('github')}
      >
        {t('auth.oauthGithub')}
      </button>
    </div>
  );
}
