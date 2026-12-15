import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { getSupabase } from '@/lib/supabase';

export interface Gallery {
  id: string;
  title: string;
  slug: string;
}

export function GalleryList({
  userId,
  onSelect,
}: {
  userId: string;
  /** Called when the user clicks a gallery to share to it. */
  onSelect?: (gallery: Gallery) => void;
}) {
  const { t } = useI18n();
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    const sb = await getSupabase();
    const { data } = await sb.from('galleries').select('id,title,slug').eq('owner_id', userId);
    setGalleries((data as Gallery[]) ?? []);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!title.trim()) return;
    const sb = await getSupabase();
    const slug = title.toLowerCase().replace(/\s+/g, '-');
    await sb.from('galleries').insert({ title, slug, owner_id: userId });
    setTitle('');
    await load();
  };

  const remove = async (id: string) => {
    const sb = await getSupabase();
    await sb.from('galleries').delete().eq('id', id);
    await load();
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex gap-2">
        <input
          className="flex-1 rounded border px-2 py-1"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('gallery.newTitlePlaceholder')}
          aria-label={t('gallery.newTitlePlaceholder')}
        />
        <button className="rounded bg-blue-600 px-3 py-1 text-white" onClick={() => void create()}>
          {t('gallery.create')}
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {galleries.map((g) => (
          <li key={g.id} className="flex items-center justify-between rounded border p-2">
            <span
              className="cursor-pointer truncate"
              onClick={() => void onSelect?.(g)}
              title={g.title}
            >
              {g.title}
            </span>
            <button className="text-red-600" onClick={() => void remove(g.id)}>
              {t('gallery.delete')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
