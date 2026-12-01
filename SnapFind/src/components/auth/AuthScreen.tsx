//! Launch sign-in / sign-up screen.
//!
//! The screen is deliberately self-contained: it reads and writes only the
//! `AuthProvider` state machine, so the same surface works in the library
//! window and in the settings webview. Every failure is a stable code from
//! `AuthProvider` and every string comes from the typed catalogs.
//!
//! Local-first promise: **Use SnapFind without an account** is always visible.
//! A build without Supabase credentials shows the "not configured" panel
//! instead of a form that can never succeed (docs/first-run-auth-and-model-setup-plan.md D3).

import { useEffect, useState, type FormEvent } from 'react';

import { useI18n, type MessageKey } from '@/lib/i18n';
import { AppLogo, CheckIcon, LockIcon, UserIcon } from '@/components/ui/icons';
import { useAuth, isValidEmail, type AuthErrorCode } from './AuthProvider';

const ERROR_KEYS: Record<AuthErrorCode, MessageKey> = {
  invalid_credentials: 'auth.error.invalid',
  email_not_confirmed: 'auth.error.emailNotConfirmed',
  email_taken: 'auth.error.emailTaken',
  rate_limited: 'auth.error.rateLimited',
  weak_password: 'auth.error.weakPassword',
  network: 'auth.error.network',
  email_invalid: 'auth.error.emailInvalid',
  generic: 'auth.error.generic',
};

const RESEND_COOLDOWN_SECONDS = 30;

const FIELD_CLASS =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 ' +
  'placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-indigo-500 disabled:bg-slate-100 dark:border-slate-700 ' +
  'dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-slate-800';

const PRIMARY_BUTTON =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 ' +
  'text-sm font-semibold text-white transition-colors hover:bg-indigo-500 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ' +
  'disabled:cursor-not-allowed disabled:bg-indigo-300 dark:disabled:bg-indigo-900';

const SECONDARY_BUTTON =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 ' +
  'bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ' +
  'disabled:cursor-not-allowed disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-900 ' +
  'dark:text-slate-200 dark:hover:bg-slate-800';

export function AuthScreen() {
  const { t } = useI18n();
  const auth = useAuth();
  const [mode, setMode] = useState<'sign_in' | 'sign_up'>('sign_in');
  const [email, setEmail] = useState(auth.email ?? '');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<AuthErrorCode | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (auth.email && auth.status === 'verify_email') setEmail(auth.email);
  }, [auth.email, auth.status]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const errorCode = localError ?? auth.error;
  const errorText = errorCode ? t(ERROR_KEYS[errorCode]) : null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);
    auth.clearError();

    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setLocalError('email_invalid');
      return;
    }
    if (mode === 'sign_up' && password.length < 8) {
      setLocalError('weak_password');
      return;
    }
    if (password.length === 0) {
      setLocalError('invalid_credentials');
      return;
    }

    if (mode === 'sign_up') await auth.signUp(trimmed, password);
    else await auth.signIn(trimmed, password);
  };

  const resend = async () => {
    const ok = await auth.resendVerification();
    if (ok) setCooldown(RESEND_COOLDOWN_SECONDS);
  };

  const backToSignIn = () => {
    setMode('sign_in');
    setPassword('');
    setLocalError(null);
    auth.backToSignIn();
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <AppLogo className="size-14 rounded-2xl object-contain" />
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{t('auth.title')}</h1>
            <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {t('auth.subtitle')}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {auth.configMissing ? (
            <ConfigMissingPanel />
          ) : auth.status === 'verify_email' ? (
            <VerifyPanel
              email={auth.email ?? email}
              busy={auth.busy}
              notice={auth.notice}
              cooldown={cooldown}
              onResend={() => void resend()}
              onCheck={() => void auth.checkVerification()}
              onBack={backToSignIn}
            />
          ) : (
            <>
              <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('sign_in');
                    setLocalError(null);
                    auth.clearError();
                  }}
                  className={
                    mode === 'sign_in'
                      ? 'rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }
                  aria-pressed={mode === 'sign_in'}
                >
                  {t('auth.signIn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('sign_up');
                    setLocalError(null);
                    auth.clearError();
                  }}
                  className={
                    mode === 'sign_up'
                      ? 'rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }
                  aria-pressed={mode === 'sign_up'}
                >
                  {t('auth.signUp')}
                </button>
              </div>

              <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">{t('auth.email')}</span>
                  <span className="relative block">
                    <UserIcon className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-slate-400" />
                    <input
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      spellCheck={false}
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setLocalError(null);
                      }}
                      disabled={auth.busy}
                      className={`${FIELD_CLASS} ps-10`}
                    />
                  </span>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">{t('auth.password')}</span>
                  <span className="relative block">
                    <LockIcon className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-slate-400" />
                    <input
                      type="password"
                      autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setLocalError(null);
                      }}
                      disabled={auth.busy}
                      className={`${FIELD_CLASS} ps-10`}
                    />
                  </span>
                  {mode === 'sign_up' ? (
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {t('auth.passwordHint')}
                    </span>
                  ) : null}
                </label>

                {errorText ? (
                  <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
                    {errorText}
                  </p>
                ) : null}

                <button
                  type="submit"
                  data-testid="auth-submit"
                  disabled={auth.busy}
                  className={PRIMARY_BUTTON}
                >
                  {auth.busy
                    ? t('auth.busy')
                    : mode === 'sign_up'
                      ? t('auth.submitSignUp')
                      : t('auth.submitSignIn')}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs uppercase tracking-wider text-slate-400">
                  {t('auth.localBadge')}
                </span>
                <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                onClick={() => void auth.continueLocally()}
                disabled={auth.busy}
                className={SECONDARY_BUTTON}
              >
                {t('auth.localOnly')}
              </button>
              <p className="mt-3 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {t('auth.localOnlyHint')}
              </p>
              {auth.error === 'network' ? (
                <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t('auth.offlineHint')}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ConfigMissingPanel() {
  const { t } = useI18n();
  const auth = useAuth();
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
        <p className="font-medium">{t('auth.configMissingTitle')}</p>
        <p className="mt-1 leading-relaxed">{t('auth.configMissingDesc')}</p>
      </div>
      <button
        type="button"
        onClick={() => void auth.continueLocally()}
        disabled={auth.busy}
        className={PRIMARY_BUTTON}
      >
        {t('auth.localOnly')}
      </button>
      <p className="text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {t('auth.localOnlyHint')}
      </p>
    </div>
  );
}

function VerifyPanel({
  email,
  busy,
  notice,
  cooldown,
  onResend,
  onCheck,
  onBack,
}: {
  email: string;
  busy: boolean;
  notice: 'resent' | 'still_unconfirmed' | null;
  cooldown: number;
  onResend: () => void;
  onCheck: () => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const auth = useAuth();
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 rounded-full bg-indigo-100 p-2 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
          <CheckIcon className="size-4" />
        </span>
        <div className="space-y-1">
          <h2 className="text-base font-semibold">{t('auth.verifyTitle')}</h2>
          <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {t('auth.verifyDesc', { email })}
          </p>
        </div>
      </div>

      {notice === 'resent' ? (
        <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
          {t('auth.resent')}
        </p>
      ) : null}
      {notice === 'still_unconfirmed' ? (
        <p role="status" className="text-sm text-amber-600 dark:text-amber-400">
          {t('auth.stillUnconfirmed')}
        </p>
      ) : null}

      <button type="button" onClick={onCheck} disabled={busy} className={PRIMARY_BUTTON}>
        {busy ? t('auth.checking') : t('auth.checkAgain')}
      </button>
      <button
        type="button"
        onClick={onResend}
        disabled={busy || cooldown > 0}
        className={SECONDARY_BUTTON}
      >
        {cooldown > 0
          ? t('auth.resendIn', { seconds: cooldown })
          : busy
            ? t('auth.resending')
            : t('auth.resend')}
      </button>
      <button
        type="button"
        onClick={() => void auth.continueLocally()}
        disabled={busy}
        className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
      >
        {t('auth.localOnly')}
      </button>
      <button
        type="button"
        onClick={onBack}
        disabled={busy}
        className="w-full text-center text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
      >
        {t('auth.backToSignIn')}
      </button>
    </div>
  );
}
