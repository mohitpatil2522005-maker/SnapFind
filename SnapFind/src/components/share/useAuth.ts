import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import type { Session, User } from '@supabase/supabase-js';

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      const sb = await getSupabase();
      if (cancelled) return;
      const { data } = await sb.auth.getSession();
      if (cancelled) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      const { data: sub } = sb.auth.onAuthStateChange((_e, s) => {
        if (cancelled) return;
        setSession(s);
        setUser(s?.user ?? null);
      });
      if (cancelled) {
        sub.subscription.unsubscribe();
        return;
      }
      unsub = () => sub.subscription.unsubscribe();
      setLoading(false);
    })().catch(() => {
      // Unconfigured build or IPC failure: stay signed out. `LoginScreen`
      // surfaces the reason when the user tries to sign in.
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  const signOut = async () => {
    const sb = await getSupabase();
    await sb.auth.signOut();
  };

  return { session, user, loading, signOut };
}
