//! Launch gate behavior: the library is unreachable until the user signs in or
//! explicitly chooses local-only mode, and a build without Supabase credentials
//! still offers that local path instead of a dead form.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const authConfigMock = vi.hoisted(() => vi.fn());
const getSupabaseMock = vi.hoisted(() => vi.fn());
const startOAuthMock = vi.hoisted(() => vi.fn());
const commandsMock = vi.hoisted(() => ({
  getSettings: vi.fn(),
  setSetting: vi.fn(),
}));

const supabaseMock = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    resend: vi.fn(),
    refreshSession: vi.fn(),
    getUser: vi.fn(),
    signOut: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
  },
}));

vi.mock('@/lib/supabase', () => ({
  getAuthConfig: authConfigMock,
  getSupabase: getSupabaseMock,
  startOAuth: startOAuthMock,
  AuthNotConfiguredError: class AuthNotConfiguredError extends Error {},
}));

vi.mock('@/tauri/commands', () => commandsMock);

import { I18nProvider } from '@/lib/i18n';
import { AuthProvider } from './AuthProvider';
import { AuthGate } from './AuthGate';

function renderGate() {
  return render(
    <I18nProvider locale="en">
      <AuthProvider>
        <AuthGate>
          <div>library-content</div>
        </AuthGate>
      </AuthProvider>
    </I18nProvider>,
  );
}

describe('AuthGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authConfigMock.mockResolvedValue({
      configured: true,
      url: 'https://example.supabase.co',
      anonKey: 'anon',
    });
    getSupabaseMock.mockResolvedValue(supabaseMock);
    commandsMock.getSettings.mockResolvedValue({});
    commandsMock.setSetting.mockResolvedValue(undefined);
    supabaseMock.auth.getSession.mockResolvedValue({ data: { session: null } });
    supabaseMock.auth.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  it('shows the sign-in screen and hides the library when signed out', async () => {
    renderGate();
    expect(await screen.findByText('Welcome to SnapFind')).toBeInTheDocument();
    expect(screen.queryByText('library-content')).not.toBeInTheDocument();
  });

  it('unlocks the library when a session already exists', async () => {
    supabaseMock.auth.getSession.mockResolvedValue({
      data: { session: { user: { email: 'user@example.com' } } },
    });
    renderGate();
    expect(await screen.findByText('library-content')).toBeInTheDocument();
    expect(screen.queryByText('Welcome to SnapFind')).not.toBeInTheDocument();
  });

  it('offers local-only mode when this build has no cloud config', async () => {
    authConfigMock.mockResolvedValue({ configured: false, url: null, anonKey: null });
    renderGate();

    expect(await screen.findByText('Cloud sign-in is not configured')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use SnapFind without an account' }));

    expect(await screen.findByText('library-content')).toBeInTheDocument();
    expect(commandsMock.setSetting).toHaveBeenCalledWith('auth_local_only', 'true');
  });

  it('honours a persisted local-only choice on the next launch', async () => {
    commandsMock.getSettings.mockResolvedValue({ auth_local_only: 'true' });
    renderGate();
    expect(await screen.findByText('library-content')).toBeInTheDocument();
  });

  it('unlocks after a successful sign-in', async () => {
    supabaseMock.auth.signInWithPassword.mockResolvedValue({
      data: { session: { user: { email: 'user@example.com' } } },
      error: null,
    });
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText('library-content')).toBeInTheDocument();
    expect(supabaseMock.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret123',
    });
    expect(commandsMock.setSetting).toHaveBeenCalledWith('auth_local_only', 'false');
  });

  it('shows a stable message for invalid credentials', async () => {
    supabaseMock.auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials' },
    });
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrong-password' },
    });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.queryByText('library-content')).not.toBeInTheDocument();
  });

  it('asks the user to confirm the email when sign-up returns no session', async () => {
    supabaseMock.auth.signUp.mockResolvedValue({
      data: { session: null },
      error: null,
    });
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.click(screen.getAllByRole('button', { name: 'Create account' })[0]);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByTestId('auth-submit'));

    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(screen.getByText(/new@example\.com/)).toBeInTheDocument();
  });

  it('sends a password reset email and shows the anti-enumeration notice', async () => {
    supabaseMock.auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'user@example.com' },
    });
    fireEvent.click(screen.getByTestId('auth-forgot-password'));

    expect(
      await screen.findByText(/If an account exists for this email/),
    ).toBeInTheDocument();
    expect(supabaseMock.auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: 'snapfind://auth/callback',
    });
    expect(screen.queryByText('library-content')).not.toBeInTheDocument();
  });

  it('rejects forgot-password with an invalid email before calling Supabase', async () => {
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByTestId('auth-forgot-password'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/valid email address/i);
    expect(supabaseMock.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('parks a PASSWORD_RECOVERY session on the set-new-password screen, then unlocks', async () => {
    supabaseMock.auth.onAuthStateChange.mockImplementation(
      (callback: (event: string, session: unknown) => void) => {
        callback('PASSWORD_RECOVERY', {
          user: { id: 'user-1', email: 'user@example.com' },
        });
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    );
    supabaseMock.auth.updateUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'user@example.com' } },
      error: null,
    });
    renderGate();

    expect(await screen.findByText('Set a new password')).toBeInTheDocument();
    expect(screen.queryByText('library-content')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'brand-new-secret' },
    });
    fireEvent.click(screen.getByTestId('auth-recovery-submit'));

    expect(await screen.findByText('library-content')).toBeInTheDocument();
    expect(supabaseMock.auth.updateUser).toHaveBeenCalledWith({ password: 'brand-new-secret' });
  });

  it('starts OAuth in the system browser from the gate buttons', async () => {
    startOAuthMock.mockResolvedValue(undefined);
    renderGate();

    await screen.findByText('Welcome to SnapFind');
    fireEvent.click(screen.getByTestId('auth-oauth-google'));
    expect(startOAuthMock).toHaveBeenCalledWith('google');

    fireEvent.click(screen.getByTestId('auth-oauth-github'));
    expect(startOAuthMock).toHaveBeenCalledWith('github');
  });
});
