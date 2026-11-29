import { useState } from 'react';
import { AuthNotConfiguredError, getSupabase } from '@/lib/supabase';

export function LoginScreen() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const login = async (provider: 'google' | 'github') => {
    setBusy(true);
    setError(null);
    try {
      const sb = await getSupabase();
      await sb.auth.signInWithOAuth({ provider });
    } catch (err) {
      setError(
        err instanceof AuthNotConfiguredError
          ? err.message
          : 'Sign-in failed. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-6">
      <h1 className="text-xl font-semibold">Sign in to share</h1>
      <p className="text-sm text-gray-500">A 3-day trial starts on signup.</p>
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
        Continue with Google
      </button>
      <button
        className="rounded bg-gray-800 px-4 py-2 text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void login('github')}
      >
        Continue with GitHub
      </button>
    </div>
  );
}
