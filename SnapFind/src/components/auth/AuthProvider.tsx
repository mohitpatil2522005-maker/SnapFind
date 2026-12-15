//! Launch authentication for every window.
//!
//! The provider owns one Supabase session lifecycle per webview and exposes a
//! small, stable state machine to the gate and the account settings section.
//! It deliberately does **not** require the cloud: when this build has no
//! Supabase config, or the user has no network, the local-only path keeps the
//! library usable (see docs/first-run-auth-and-model-setup-plan.md D3).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';

import {
  getAuthConfig,
  getSupabase,
  localLoginAccount,
  localLogoutAccount,
  localRegisterAccount,
  localSessionAccount,
} from '@/lib/supabase';
import { getSettings, setSetting } from '@/tauri/commands';

export type AuthStatus = 'booting' | 'signed_out' | 'verify_email' | 'unlocked' | 'local_only';

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'email_taken'
  | 'rate_limited'
  | 'weak_password'
  | 'network'
  | 'email_invalid'
  | 'username_taken'
  | 'invalid_username'
  | 'local_invalid'
  | 'generic';

export type AuthNotice = 'resent' | 'still_unconfirmed' | null;

export interface AuthState {
  status: AuthStatus;
  email: string | null;
  /** Username when signed in with an on-device local account. */
  localAccount: string | null;
  error: AuthErrorCode | null;
  notice: AuthNotice;
  configMissing: boolean;
  busy: boolean;
}

export interface AuthContextValue extends AuthState {
  signIn(email: string, password: string): Promise<boolean>;
  signUp(email: string, password: string): Promise<boolean>;
  /** Sign in with an on-device local account (works without any cloud config). */
  signInLocal(username: string, password: string): Promise<boolean>;
  /** Create an on-device local account and sign in with it. */
  signUpLocal(username: string, password: string): Promise<boolean>;
  resendVerification(): Promise<boolean>;
  checkVerification(): Promise<void>;
  continueLocally(): Promise<void>;
  signOut(): Promise<void>;
  exitLocalOnly(): Promise<void>;
  backToSignIn(): void;
  clearError(): void;
}

export const LOCAL_ONLY_SETTING = 'auth_local_only';

const INITIAL_STATE: AuthState = {
  status: 'booting',
  email: null,
  localAccount: null,
  error: null,
  notice: null,
  configMissing: false,
  busy: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Supabase messages are provider-specific; the UI only ever sees a stable code. */
export function mapAuthError(message: string): AuthErrorCode {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials') || text.includes('invalid credentials')) {
    return 'invalid_credentials';
  }
  if (text.includes('email not confirmed') || text.includes('email not verified')) {
    return 'email_not_confirmed';
  }
  if (
    text.includes('already registered') ||
    text.includes('already exists') ||
    text.includes('user already registered')
  ) {
    return 'email_taken';
  }
  if (text.includes('rate limit') || text.includes('too many')) return 'rate_limited';
  if (
    text.includes('password') &&
    (text.includes('least') || text.includes('weak') || text.includes('short'))
  ) {
    return 'weak_password';
  }
  if (
    text.includes('fetch') ||
    text.includes('network') ||
    text.includes('failed to fetch') ||
    text.includes('timeout')
  ) {
    return 'network';
  }
  return 'generic';
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

async function readLocalOnly(): Promise<boolean> {
  try {
    const settings = await getSettings();
    return settings[LOCAL_ONLY_SETTING] === 'true';
  } catch {
    return false;
  }
}

/** Fire-and-forget local session clear that also survives non-Tauri previews
 *  (where `invoke` throws synchronously instead of rejecting). */
async function clearLocalSession(): Promise<void> {
  try {
    await localLogoutAccount();
  } catch {
    // No Tauri runtime (browser preview/tests): nothing to clear.
  }
}

async function readLocalSession(): Promise<string | null> {
  try {
    const name = await localSessionAccount();
    return name && name.length > 0 ? name : null;
  } catch {
    return null;
  }
}

/** Map a Rust local-auth error code to a stable frontend error code. */
function mapLocalError(message: string): AuthErrorCode {
  if (message.includes('username_taken')) return 'username_taken';
  if (message.includes('invalid_username')) return 'invalid_username';
  if (message.includes('weak_password')) return 'weak_password';
  if (message.includes('invalid_credentials')) return 'local_invalid';
  return 'generic';
}

async function persistLocalOnly(value: boolean): Promise<void> {
  try {
    await setSetting(LOCAL_ONLY_SETTING, value ? 'true' : 'false');
  } catch {
    // The settings table is unavailable (tests/browser preview). The in-memory
    // state still works for this window.
  }
}

function emailOf(user: User | null | undefined): string | null {
  return user?.email ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(INITIAL_STATE);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const applySession = useCallback((user: User) => {
    // A cloud session supersedes any local-account session on this device.
    void clearLocalSession();
    setState((current) => ({
      ...current,
      status: 'unlocked',
      email: emailOf(user),
      localAccount: null,
      error: null,
      notice: null,
      busy: false,
    }));
  }, []);

  const applyLocalSession = useCallback((username: string) => {
    setState((current) => ({
      ...current,
      status: 'unlocked',
      email: null,
      localAccount: username,
      error: null,
      notice: null,
      busy: false,
    }));
  }, []);

  const resetToSignedOut = useCallback(() => {
    setState((current) => ({
      ...current,
      status: 'signed_out',
      email: null,
      localAccount: null,
      error: null,
      notice: null,
      busy: false,
    }));
  }, []);

  // Boot once per webview. StrictMode's mount/unmount/mount cycle is handled by
  // the `cancelled` flag: the first effect's subscription is disposed before the
  // second effect starts, and only the live one writes state.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const boot = async () => {
      setState((current) => ({ ...current, status: 'booting' }));
      const localOnly = await readLocalOnly();
      const localName = await readLocalSession();
      let configured = false;
      try {
        const config = await getAuthConfig();
        configured = config.configured;
      } catch {
        configured = false;
      }
      if (cancelled) return;

      if (!configured) {
        if (localName) {
          applyLocalSession(localName);
          setState((current) => ({ ...current, configMissing: true }));
        } else {
          setState((current) => ({
            ...current,
            configMissing: true,
            status: localOnly ? 'local_only' : 'signed_out',
          }));
        }
        return;
      }

      setState((current) => ({ ...current, configMissing: false }));
      try {
        const sb = await getSupabase();
        if (cancelled) return;
        const { data } = await sb.auth.getSession();
        if (cancelled) return;
        if (data.session?.user) {
          applySession(data.session.user);
        } else if (localName) {
          applyLocalSession(localName);
        } else {
          setState((current) => ({
            ...current,
            status: localOnly ? 'local_only' : 'signed_out',
          }));
        }
        const { data: subscription } = sb.auth.onAuthStateChange((event, session) => {
          if (cancelled) return;
          if (event === 'SIGNED_OUT') {
            resetToSignedOut();
            return;
          }
          if (session?.user) applySession(session.user);
        });
        unsubscribe = () => subscription.subscription.unsubscribe();
        if (cancelled) unsubscribe();
      } catch {
        if (cancelled) return;
        if (localName) {
          applyLocalSession(localName);
          return;
        }
        setState((current) => ({
          ...current,
          status: localOnly ? 'local_only' : 'signed_out',
          error: 'network',
        }));
      }
    };

    void boot();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [applySession, applyLocalSession, resetToSignedOut]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setState((current) => ({ ...current, busy: true, error: null, notice: null }));
      try {
        const sb = await getSupabase();
        const { data, error } = await sb.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          const code = mapAuthError(error.message);
          if (!mounted.current) return false;
          setState((current) => ({
            ...current,
            busy: false,
            error: code,
            email: email.trim(),
            status: code === 'email_not_confirmed' ? 'verify_email' : 'signed_out',
          }));
          return false;
        }
        if (data.session?.user) {
          await persistLocalOnly(false);
          if (!mounted.current) return true;
          applySession(data.session.user);
          return true;
        }
        if (!mounted.current) return false;
        setState((current) => ({
          ...current,
          busy: false,
          error: 'generic',
          email: email.trim(),
        }));
        return false;
      } catch {
        if (!mounted.current) return false;
        setState((current) => ({ ...current, busy: false, error: 'network' }));
        return false;
      }
    },
    [applySession],
  );

  const signUp = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setState((current) => ({ ...current, busy: true, error: null, notice: null }));
      try {
        const sb = await getSupabase();
        const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
        if (error) {
          if (!mounted.current) return false;
          setState((current) => ({
            ...current,
            busy: false,
            error: mapAuthError(error.message),
            email: email.trim(),
          }));
          return false;
        }
        if (data.session?.user) {
          await persistLocalOnly(false);
          if (!mounted.current) return true;
          applySession(data.session.user);
          return true;
        }
        if (!mounted.current) return false;
        setState((current) => ({
          ...current,
          busy: false,
          status: 'verify_email',
          email: email.trim(),
          error: null,
        }));
        return true;
      } catch {
        if (!mounted.current) return false;
        setState((current) => ({ ...current, busy: false, error: 'network' }));
        return false;
      }
    },
    [applySession],
  );

  const resendVerification = useCallback(async (): Promise<boolean> => {
    const email = state.email;
    if (!email) return false;
    setState((current) => ({ ...current, busy: true, error: null, notice: null }));
    try {
      const sb = await getSupabase();
      const { error } = await sb.auth.resend({ type: 'signup', email });
      if (!mounted.current) return false;
      setState((current) => ({
        ...current,
        busy: false,
        error: error ? mapAuthError(error.message) : null,
        notice: error ? null : 'resent',
      }));
      return !error;
    } catch {
      if (!mounted.current) return false;
      setState((current) => ({ ...current, busy: false, error: 'network' }));
      return false;
    }
  }, [state.email]);

  const checkVerification = useCallback(async (): Promise<void> => {
    setState((current) => ({ ...current, busy: true, error: null, notice: null }));
    try {
      const sb = await getSupabase();
      const { data } = await sb.auth.refreshSession();
      if (data.session?.user) {
        if (!mounted.current) return;
        await persistLocalOnly(false);
        if (!mounted.current) return;
        applySession(data.session.user);
        return;
      }
      const { data: userData } = await sb.auth.getUser();
      if (!mounted.current) return;
      setState((current) => ({
        ...current,
        busy: false,
        notice: userData.user?.email_confirmed_at ? null : 'still_unconfirmed',
      }));
    } catch {
      if (!mounted.current) return;
      setState((current) => ({ ...current, busy: false, error: 'network' }));
    }
  }, [applySession]);

  const signInLocal = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      setState((current) => ({ ...current, busy: true, error: null, notice: null }));
      try {
        const name = await localLoginAccount(username.trim(), password);
        await persistLocalOnly(false);
        if (!mounted.current) return true;
        applyLocalSession(name);
        return true;
      } catch (err) {
        if (!mounted.current) return false;
        const message = err instanceof Error ? err.message : String(err);
        setState((current) => ({ ...current, busy: false, error: mapLocalError(message) }));
        return false;
      }
    },
    [applyLocalSession],
  );

  const signUpLocal = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      setState((current) => ({ ...current, busy: true, error: null, notice: null }));
      try {
        const name = await localRegisterAccount(username.trim(), password);
        await persistLocalOnly(false);
        if (!mounted.current) return true;
        applyLocalSession(name);
        return true;
      } catch (err) {
        if (!mounted.current) return false;
        const message = err instanceof Error ? err.message : String(err);
        setState((current) => ({ ...current, busy: false, error: mapLocalError(message) }));
        return false;
      }
    },
    [applyLocalSession],
  );

  const continueLocally = useCallback(async (): Promise<void> => {
    await persistLocalOnly(true);
    if (!mounted.current) return;
    setState((current) => ({
      ...current,
      status: 'local_only',
      error: null,
      notice: null,
      busy: false,
    }));
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    try {
      const sb = await getSupabase();
      await sb.auth.signOut();
    } catch {
      // A failed remote sign-out must still clear the local gate.
    }
    await clearLocalSession();
    await persistLocalOnly(false);
    if (mounted.current) resetToSignedOut();
  }, [resetToSignedOut]);

  const exitLocalOnly = useCallback(async (): Promise<void> => {
    await persistLocalOnly(false);
    if (mounted.current) resetToSignedOut();
  }, [resetToSignedOut]);

  const backToSignIn = useCallback(() => resetToSignedOut(), [resetToSignedOut]);

  const clearError = useCallback(() => {
    setState((current) => ({ ...current, error: null, notice: null }));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      signIn,
      signUp,
      signInLocal,
      signUpLocal,
      resendVerification,
      checkVerification,
      continueLocally,
      signOut,
      exitLocalOnly,
      backToSignIn,
      clearError,
    }),
    [
      state,
      signIn,
      signUp,
      signInLocal,
      signUpLocal,
      resendVerification,
      checkVerification,
      continueLocally,
      signOut,
      exitLocalOnly,
      backToSignIn,
      clearError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
