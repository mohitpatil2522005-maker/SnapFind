import { useEffect, useState } from 'react';
import { getSupabase, getSupabaseConfig } from '@/lib/supabase';
import { useAuth } from './useAuth';
import { LoginScreen } from './LoginScreen';
import { GalleryList } from './GalleryList';
import { GalleryUpload } from './GalleryUpload';
import { GalleryQr } from './GalleryQr';

export function SharePage({ initialPaths }: { initialPaths?: string[] } = {}) {
  const { session, user, signOut } = useAuth();
  const [trialDays, setTrialDays] = useState<number | null>(null);
  const [expired, setExpired] = useState(false);
  const [selectedGallery, setSelectedGallery] = useState<{
    id: string;
    slug: string;
    title: string;
  } | null>(null);
  const [supabaseUrl, setSupabaseUrl] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [configLoading, setConfigLoading] = useState(true);

  // Resolve the Supabase URL (for the QR share link) and the user's access
  // token (needed to upload photos to the gallery).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await getSupabaseConfig();
        if (!cancelled) setSupabaseUrl(cfg.url);
      } catch {
        if (!cancelled) setSupabaseUrl(null);
      }
      try {
        const sb = await getSupabase();
        const { data } = await sb.auth.getSession();
        if (!cancelled) setAccessToken(data.session?.access_token ?? null);
      } catch {
        if (!cancelled) setAccessToken(null);
      }
      if (!cancelled) setConfigLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Trial window (existing behaviour, unchanged).
  useEffect(() => {
    if (!user) return;
    (async () => {
      const sb = await getSupabase();
      const { data } = await sb.from('profiles').select('trial_ends_at').eq('id', user.id).single();
      if (data?.trial_ends_at) {
        const ends = new Date(data.trial_ends_at).getTime();
        const days = Math.ceil((ends - Date.now()) / (1000 * 60 * 60 * 24));
        setTrialDays(days);
        setExpired(days <= 0);
      }
    })();
  }, [user]);

  if (!session || !user) return <LoginScreen />;
  if (configLoading) {
    return <div className="p-6">Preparing sharing…</div>;
  }
  if (expired) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold">Trial expired</h1>
        <p className="text-sm text-gray-500">Upgrade to continue sharing.</p>
      </div>
    );
  }
  if (!supabaseUrl || !accessToken) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold">Sharing not configured</h1>
        <p className="text-sm text-gray-500">
          This build has no Supabase URL. Sign in and configure sharing to create gallery links.
        </p>
      </div>
    );
  }

  const shareUrl = `${supabaseUrl}/functions/v1/gallery?slug=${selectedGallery?.slug ?? ''}`;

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
      <div className="flex flex-col gap-4 p-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Create or pick a gallery, upload photos to it, then show the QR code
          to anyone who should browse and download.
        </p>
        <GalleryList userId={user.id} onSelect={setSelectedGallery} />
        {selectedGallery && (
          <div className="rounded-xl border p-4">
            <h2 className="text-sm font-semibold">{selectedGallery.title}</h2>
            <p className="text-xs text-slate-500 mb-3 break-all">
              Share link: {shareUrl}
            </p>
            <GalleryUpload
              galleryId={selectedGallery.id}
              accessToken={accessToken}
              paths={initialPaths}
            />
            <div className="mt-4 flex flex-col items-center gap-2">
              <GalleryQr slug={selectedGallery.slug} supabaseUrl={supabaseUrl} />
              <p className="text-xs text-slate-500 text-center">
                Recipient scans to browse and download
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
