import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { getSupabase } from '@/lib/supabase';
import { uploadGalleryPhotos } from '@/tauri/share';

export function GalleryUpload({
  galleryId,
  accessToken,
}: {
  galleryId: string;
  accessToken: string;
}) {
  const [progress, setProgress] = useState(0);
  const [failures, setFailures] = useState<string[]>([]);

  const pick = async () => {
    const selected = await open({ multiple: true });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    setProgress(0);
    setFailures([]);
    const report = await uploadGalleryPhotos(galleryId, accessToken, paths);
    const sb = await getSupabase();
    for (const p of report.uploaded) {
      await sb.from('photos').insert({
        gallery_id: galleryId,
        url: p.url,
        path: p.path,
        width: p.width,
        height: p.height,
      });
    }
    setFailures(report.failed.map((f) => `${f.file}: ${f.error}`));
    setProgress(100);
  };

  return (
    <div className="flex flex-col gap-2 p-4">
      <button className="rounded bg-blue-600 px-4 py-2 text-white" onClick={() => void pick()}>
        Upload photos
      </button>
      <p className="text-sm">Progress: {progress}%</p>
      {failures.length > 0 && (
        <ul className="text-sm text-red-600">
          {failures.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
