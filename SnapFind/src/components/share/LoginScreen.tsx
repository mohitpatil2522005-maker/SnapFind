import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useOptionalAuth } from '@/components/auth/AuthProvider';
import { AuthNotConfiguredError, startOAuth, type OAuthProvider } from '@/lib/supabase';

export interface LoginScreenProps {
  /** Optional callback to jump straight to Studio Wi-Fi / Offline share without cloud login. */
  onUseLocalShare?: () => void;
}

export function LoginScreen({ onUseLocalShare }: LoginScreenProps = {}) {
  const { t } = useI18n();
  const appAuth = useOptionalAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPasswordForm, setShowPasswordForm] = useState(false);

  const loginOAuth = async (provider: OAuthProvider) => {
    setBusy(true);
    setError(null);
    try {
      await startOAuth(provider);
    } catch (err) {
      setError(err instanceof AuthNotConfiguredError ? err.message : t('share.signInFailed'));
    } finally {
      setBusy(false);
    }
  };

  const loginPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password || !appAuth) return;
    setBusy(true);
    setError(null);
    const ok = await appAuth.signIn(email, password);
    if (!ok) {
      setError(t('share.signInFailed'));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-6 text-sf-text">
      <div>
        <h1 className="text-xl font-semibold">{t('share.signInTitle')}</h1>
        <p className="mt-1 text-sm text-sf-muted">{t('share.trialNote')}</p>
      </div>
      {error ? (
        <p role="alert" className="rounded-lg bg-sf-danger/15 px-3 py-2 text-sm text-sf-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2.5">
        <Button disabled={busy} onClick={() => void loginOAuth('google')}>
          {t('auth.oauthGoogle')}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void loginOAuth('github')}>
          {t('auth.oauthGithub')}
        </Button>
      </div>

      <div className="border-t border-sf-line pt-3">
        <button
          type="button"
          className="text-xs font-medium text-sf-accent hover:underline"
          onClick={() => setShowPasswordForm((v) => !v)}
        >
          {showPasswordForm ? 'Hide email sign-in' : 'Sign in with email & password'}
        </button>
        {showPasswordForm ? (
          <form className="mt-3 flex flex-col gap-2.5" onSubmit={(e) => void loginPassword(e)}>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('auth.email')}
              aria-label={t('auth.email')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              aria-label={t('auth.passwordPlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <Button type="submit" disabled={busy}>
              {t('auth.signIn')}
            </Button>
          </form>
        ) : null}
      </div>

      {onUseLocalShare ? (
        <div className="rounded-xl border border-sf-line bg-sf-field p-3 text-center">
          <p className="text-xs text-sf-muted">
            Need to share photos right now without cloud sign-in?
          </p>
          <Button variant="ghost" size="sm" className="mt-1.5" onClick={onUseLocalShare}>
            {t('share.modeLan')} / {t('share.modeOffline')} →
          </Button>
        </div>
      ) : null}
    </div>
  );
}
