import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './useAuth';
import { LoginScreen } from './LoginScreen';
import { GalleryList } from './GalleryList';

export function SharePage() {
  const { session, user, signOut } = useAuth();
  const [trialDays, setTrialDays] = useState<number | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const sb = await getSupabase();
      const { data } = await sb
        .from('profiles')
        .select('trial_ends_at')
        .eq('id', user.id)
        .single();
      if (data?.trial_ends_at) {
        const ends = new Date(data.trial_ends_at).getTime();
        const days = Math.ceil((ends - Date.now()) / (1000 * 60 * 60 * 24));
        setTrialDays(days);
        setExpired(days <= 0);
      }
    })();
  }, [user]);

  if (!session || !user) return <LoginScreen />;

  if (expired) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold">Trial expired</h1>
        <p className="text-sm text-gray-500">Upgrade to continue sharing.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between p-4">
        <span className="rounded bg-yellow-200 px-2 py-1 text-sm">
          Trial: {trialDays ?? '?'} days left
        </span>
        <button className="text-sm text-blue-600" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <GalleryList userId={user.id} />
    </div>
  );
}
