//! Launch sign-in / sign-up screen aligned with Flow 1 (Screens 1.1–1.4).
//!
//! Reads and writes only the `AuthProvider` state machine, preserving
//! local-only mode as a first-class path and clear inline validation banners.

import { useEffect, useState, type FormEvent } from 'react';

import { useI18n, type MessageKey } from '@/lib/i18n';
import {
  AppLogo,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  ShieldIcon,
  UserIcon,
} from '@/components/ui/icons';
import { useAuth, isValidEmail, type AuthErrorCode } from './AuthProvider';
import { startOAuth, type OAuthProvider } from '@/lib/supabase';

const ERROR_KEYS: Record<AuthErrorCode, MessageKey> = {
  invalid_credentials: 'auth.error.invalid',
  email_not_confirmed: 'auth.error.emailNotConfirmed',
  email_taken: 'auth.error.emailTaken',
  rate_limited: 'auth.error.rateLimited',
  weak_password: 'auth.error.weakPassword',
  network: 'auth.error.network',
  email_invalid: 'auth.error.emailInvalid',
  username_taken: 'auth.error.usernameTaken',
  invalid_username: 'auth.error.invalidUsername',
  local_invalid: 'auth.error.localInvalid',
  generic: 'auth.error.generic',
};

const RESEND_COOLDOWN_SECONDS = 30;

const FIELD_CLASS =
  'h-12 w-full rounded-[10px] border border-sf-line bg-sf-field px-3.5 text-sm text-sf-text ' +
  'placeholder:text-sf-muted focus-visible:border-sf-focus focus-visible:outline-2 ' +
  'focus-visible:outline-offset-0 focus-visible:outline-sf-focus disabled:bg-sf-disabled';

const PRIMARY_BUTTON =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-sf-accent px-5 ' +
  'text-sm font-semibold text-sf-on-accent transition-colors hover:bg-sf-accent-strong ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

const SECONDARY_BUTTON =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-sf-line ' +
  'bg-sf-card px-5 text-sm font-medium text-sf-text transition-colors hover:bg-sf-card-hover ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus ' +
  'disabled:cursor-not-allowed disabled:text-sf-disabled-text';

export function AuthScreen() {
  const { t } = useI18n();
  const auth = useAuth();
  const [mode, setMode] = useState<'sign_in' | 'sign_up'>('sign_in');
  const [email, setEmail] = useState(auth.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showLocal, setShowLocal] = useState(false);
  const [localError, setLocalError] = useState<AuthErrorCode | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resetNotice, setResetNotice] = useState(false);
  const [resetCooldown, setResetCooldown] = useState(0);

  useEffect(() => {
    if (auth.email && auth.status === 'verify_email') setEmail(auth.email);
  }, [auth.email, auth.status]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResetCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resetCooldown]);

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

  // Anti-enumeration: the notice is identical whether or not the email has
  // an account (Supabase answers success either way), and the 30s cooldown
  // matches the resend-verification discipline above.
  const forgotPassword = async () => {
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setLocalError('email_invalid');
      return;
    }
    setResetNotice(false);
    const ok = await auth.resetPassword(trimmed);
    if (ok) {
      setResetNotice(true);
      setResetCooldown(RESEND_COOLDOWN_SECONDS);
    }
  };

  // OAuth leaves via the system browser and returns on the snapfind://
  // deep link (AuthProvider handles the callback session).
  const oauth = async (provider: OAuthProvider): Promise<void> => {
    setLocalError(null);
    auth.clearError();
    try {
      await startOAuth(provider);
    } catch {
      setLocalError('generic');
    }
  };

  const backToSignIn = () => {
    setMode('sign_in');
    setPassword('');
    setLocalError(null);
    auth.backToSignIn();
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-sf-canvas px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-sf-text">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl border border-sf-line bg-sf-card shadow-sm">
            <AppLogo className="size-10 rounded-xl object-contain" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-sf-text">{t('auth.title')}</h1>
            <p className="text-sm leading-relaxed text-sf-muted">{t('auth.subtitle')}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-sf-line bg-sf-card p-6 shadow-sm">
          {auth.configMissing ? (
            <ConfigMissingPanel />
          ) : auth.status === 'password_recovery' ? (
            <RecoveryPanel />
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
              <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('sign_in');
                    setLocalError(null);
                    setResetNotice(false);
                    auth.clearError();
                  }}
                  className={
                    mode === 'sign_in'
                      ? 'min-h-11 rounded-lg bg-sf-accent px-3 py-2 text-sm font-medium text-sf-on-accent shadow-xs'
                      : 'min-h-11 rounded-lg px-3 py-2 text-sm font-medium text-sf-muted hover:text-sf-text'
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
                    setResetNotice(false);
                    auth.clearError();
                  }}
                  className={
                    mode === 'sign_up'
                      ? 'min-h-11 rounded-lg bg-sf-accent px-3 py-2 text-sm font-medium text-sf-on-accent shadow-xs'
                      : 'min-h-11 rounded-lg px-3 py-2 text-sm font-medium text-sf-muted hover:text-sf-text'
                  }
                  aria-pressed={mode === 'sign_up'}
                >
                  {t('auth.signUp')}
                </button>
              </div>

              <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-sf-secondary">
                    {t('auth.email')}
                  </span>
                  <span className="relative block">
                    <UserIcon className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 text-sf-muted" />
                    <input
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      spellCheck={false}
                      placeholder="you@example.com"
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
                  <span className="block text-xs font-medium text-sf-secondary">
                    {t('auth.password')}
                  </span>
                  <span className="relative block">
                    <LockIcon className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 text-sf-muted" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
                      placeholder={t('auth.passwordPlaceholder')}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setLocalError(null);
                      }}
                      disabled={auth.busy}
                      className={`${FIELD_CLASS} ps-10 pe-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      className="absolute inset-y-0 end-1 my-auto flex size-10 items-center justify-center rounded-lg text-sf-muted hover:text-sf-text focus-visible:outline-2 focus-visible:outline-sf-focus"
                    >
                      {showPassword ? (
                        <EyeOffIcon className="size-4" />
                      ) : (
                        <EyeIcon className="size-4" />
                      )}
                    </button>
                  </span>
                  {mode === 'sign_up' ? (
                    <span className="block text-xs text-sf-muted">{t('auth.passwordHint')}</span>
                  ) : null}
                </label>

                {mode === 'sign_in' ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      data-testid="auth-forgot-password"
                      onClick={() => void forgotPassword()}
                      disabled={auth.busy || resetCooldown > 0}
                      className="min-h-11 rounded-lg px-2 text-sm font-medium text-sf-accent hover:underline focus-visible:outline-2 focus-visible:outline-sf-focus disabled:cursor-not-allowed disabled:text-sf-disabled-text disabled:no-underline"
                    >
                      {t('auth.forgotPassword')}
                      {resetCooldown > 0 ? ` (${resetCooldown})` : ''}
                    </button>
                  </div>
                ) : null}

                {resetNotice ? (
                  <div
                    role="status"
                    className="rounded-xl border border-sf-line bg-sf-elevated/60 px-3.5 py-2.5 text-sm text-sf-text"
                  >
                    {t('auth.resetSent')}
                  </div>
                ) : null}

                {errorText ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-sf-danger/45 bg-sf-danger/14 px-3.5 py-2.5 text-sm text-sf-danger"
                  >
                    <ShieldIcon className="mt-0.5 size-4 shrink-0" />
                    <span>{errorText}</span>
                  </div>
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

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="auth-oauth-google"
                    onClick={() => void oauth('google')}
                    disabled={auth.busy}
                    className={SECONDARY_BUTTON}
                  >
                    {t('auth.oauthGoogle')}
                  </button>
                  <button
                    type="button"
                    data-testid="auth-oauth-github"
                    onClick={() => void oauth('github')}
                    disabled={auth.busy}
                    className={SECONDARY_BUTTON}
                  >
                    {t('auth.oauthGithub')}
                  </button>
                </div>
              </form>

              <div className="mt-4 flex items-center gap-2 rounded-xl border border-sf-line bg-sf-elevated/60 px-3 py-2 text-xs text-sf-muted">
                <ShieldIcon className="size-4 shrink-0 text-sf-positive" />
                <span>{t('auth.localAssurance')}</span>
              </div>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-sf-line" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-sf-muted">
                  {t('auth.localBadge')}
                </span>
                <span className="h-px flex-1 bg-sf-line" />
              </div>

              <button
                type="button"
                onClick={() => void auth.continueLocally()}
                disabled={auth.busy}
                className={SECONDARY_BUTTON}
              >
                {t('auth.localOnly')}
              </button>
              <p className="mt-3 text-center text-xs leading-relaxed text-sf-muted">
                {t('auth.localOnlyHint')}
              </p>
              {auth.error === 'network' ? (
                <p className="mt-2 text-center text-xs text-sf-muted">{t('auth.offlineHint')}</p>
              ) : null}
              <button
                type="button"
                onClick={() => setShowLocal((prev) => !prev)}
                aria-expanded={showLocal}
                className="mt-3 flex min-h-11 w-full items-center justify-center text-sm font-medium text-sf-accent hover:underline"
              >
                {t('auth.localAccountTitle')}
              </button>
              {showLocal ? (
                <div className="mt-2">
                  <LocalAccountForm />
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Set-new-password step after a PASSWORD_RECOVERY session arrives (the
 * reset-email link returning into the app). Success unlocks via the
 * provider; the gate stays locked until then.
 */
function RecoveryPanel() {
  const { t } = useI18n();
  const auth = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [localError, setLocalError] = useState<AuthErrorCode | null>(null);

  const errorCode = localError ?? auth.error;
  const errorText = errorCode ? t(ERROR_KEYS[errorCode]) : null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);
    auth.clearError();
    if (newPassword.length < 8) {
      setLocalError('weak_password');
      return;
    }
    await auth.completePasswordRecovery(newPassword);
  };

  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-sf-text">{t('auth.recoveryTitle')}</h2>
        <p className="text-sm leading-relaxed text-sf-muted">{t('auth.recoveryDesc')}</p>
      </div>
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-sf-secondary">{t('auth.newPassword')}</span>
        <span className="relative block">
          <LockIcon className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 text-sf-muted" />
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setLocalError(null);
            }}
            disabled={auth.busy}
            className={`${FIELD_CLASS} ps-10`}
          />
        </span>
      </label>
      <span className="block text-xs text-sf-muted">{t('auth.passwordHint')}</span>
      {errorText ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-sf-danger/45 bg-sf-danger/14 px-3.5 py-2.5 text-sm text-sf-danger"
        >
          <ShieldIcon className="mt-0.5 size-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      ) : null}
      <button
        type="submit"
        data-testid="auth-recovery-submit"
        disabled={auth.busy}
        className={PRIMARY_BUTTON}
      >
        {t('auth.submitNewPassword')}
      </button>
    </form>
  );
}

function ConfigMissingPanel() {
  const { t } = useI18n();
  const auth = useAuth();
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-sf-warning/40 bg-sf-warning/14 p-3.5 text-sm text-sf-warning">
        <p className="font-medium text-sf-text">{t('auth.configMissingTitle')}</p>
        <p className="mt-1 leading-relaxed text-sf-secondary">{t('auth.configMissingDesc')}</p>
      </div>
      <LocalAccountForm />
      <button
        type="button"
        onClick={() => void auth.continueLocally()}
        disabled={auth.busy}
        className={SECONDARY_BUTTON}
      >
        {t('auth.localOnly')}
      </button>
      <p className="text-center text-xs leading-relaxed text-sf-muted">{t('auth.localOnlyHint')}</p>
    </div>
  );
}

/**
 * On-device username/password account. Shown when cloud sign-in is not
 * configured in this build (and as an option otherwise) so login / sign-up
 * always work — offline, against hashes stored on this device.
 */
function LocalAccountForm() {
  const { t } = useI18n();
  const auth = useAuth();
  const [mode, setMode] = useState<'sign_in' | 'sign_up'>('sign_in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<AuthErrorCode | null>(null);

  const errorCode = localError ?? auth.error;
  const errorText = errorCode ? t(ERROR_KEYS[errorCode]) : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);
    auth.clearError();
    const name = username.trim();
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(name)) {
      setLocalError('invalid_username');
      return;
    }
    if (mode === 'sign_up' && password.length < 8) {
      setLocalError('weak_password');
      return;
    }
    if (password.length === 0) {
      setLocalError('local_invalid');
      return;
    }
    void (mode === 'sign_up' ? auth.signUpLocal(name, password) : auth.signInLocal(name, password));
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-center">
        <h2 className="text-base font-semibold text-sf-text">{t('auth.localAccountTitle')}</h2>
        <p className="text-xs leading-relaxed text-sf-muted">{t('auth.localAccountDesc')}</p>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-sf-line bg-sf-canvas p-1">
        <button
          type="button"
          onClick={() => {
            setMode('sign_in');
            setLocalError(null);
            auth.clearError();
          }}
          aria-pressed={mode === 'sign_in'}
          className={
            mode === 'sign_in'
              ? 'min-h-11 rounded-lg bg-sf-accent px-3 py-2 text-sm font-medium text-sf-on-accent shadow-xs'
              : 'min-h-11 rounded-lg px-3 py-2 text-sm font-medium text-sf-muted hover:text-sf-text'
          }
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
          aria-pressed={mode === 'sign_up'}
          className={
            mode === 'sign_up'
              ? 'min-h-11 rounded-lg bg-sf-accent px-3 py-2 text-sm font-medium text-sf-on-accent shadow-xs'
              : 'min-h-11 rounded-lg px-3 py-2 text-sm font-medium text-sf-muted hover:text-sf-text'
          }
        >
          {t('auth.signUp')}
        </button>
      </div>

      <form className="space-y-4" onSubmit={submit} noValidate>
        <label className="block space-y-1.5">
          <span className="block text-xs font-medium text-sf-secondary">{t('auth.username')}</span>
          <span className="relative block">
            <UserIcon className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 text-sf-muted" />
            <input
              type="text"
              autoComplete="username"
              spellCheck={false}
              placeholder="username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setLocalError(null);
              }}
              disabled={auth.busy}
              className={`${FIELD_CLASS} ps-10`}
            />
          </span>
        </label>

        <label className="block space-y-1.5">
          <span className="block text-xs font-medium text-sf-secondary">{t('auth.password')}</span>
          <input
            type="password"
            autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
            placeholder=""
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setLocalError(null);
            }}
            disabled={auth.busy}
            className={FIELD_CLASS}
          />
          {mode === 'sign_up' ? (
            <span className="block text-xs text-sf-muted">{t('auth.passwordHint')}</span>
          ) : null}
        </label>

        {errorText ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-sf-danger/45 bg-sf-danger/14 px-3.5 py-2.5 text-sm text-sf-danger"
          >
            <ShieldIcon className="mt-0.5 size-4 shrink-0" />
            <span>{errorText}</span>
          </div>
        ) : null}

        <button
          type="submit"
          data-testid="local-auth-submit"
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
        <span className="mt-0.5 rounded-full bg-sf-accent-soft p-2 text-sf-accent">
          <CheckIcon className="size-4" />
        </span>
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-sf-text">{t('auth.verifyTitle')}</h2>
          <p className="text-sm leading-relaxed text-sf-muted">{t('auth.verifyDesc', { email })}</p>
        </div>
      </div>

      {notice === 'resent' ? (
        <p role="status" className="text-sm text-sf-positive">
          {t('auth.resent')}
        </p>
      ) : null}
      {notice === 'still_unconfirmed' ? (
        <p role="status" className="text-sm text-sf-warning">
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
        className="w-full text-center text-xs font-medium text-sf-muted hover:text-sf-text"
      >
        {t('auth.localOnly')}
      </button>
      <button
        type="button"
        onClick={onBack}
        disabled={busy}
        className="w-full text-center text-sm font-medium text-sf-muted hover:text-sf-text"
      >
        {t('auth.backToSignIn')}
      </button>
    </div>
  );
}
