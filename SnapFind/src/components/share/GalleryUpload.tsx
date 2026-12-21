import { useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { useI18n } from '@/lib/i18n';
import { getSupabase } from '@/lib/supabase';
import type { UploadReport } from '@/tauri/share';
import { uploadGalleryPhotos } from '@/tauri/share';

export function GalleryUpload({
  galleryId,
  accessToken,
  paths: preSelectedPaths,
}: {
  galleryId: string;
  accessToken: string;
  /** Pre-selected file paths to upload (library / folder share). When omitted,
   *  a file picker opens so the user chooses files themselves. */
  paths?: string[];
}) {
  const { t } = useI18n();
  const [progress, setProgress] = useState(0);
  const [failures, setFailures] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Identity of the path list already sent. Without this, `busy` flipping back
  // to false after a successful upload re-ran the auto-upload effect and sent
  // the same photos again, forever.
  const uploadedSignature = useRef<string | null>(null);

  const pick = async () => {
    const selected = await open({ multiple: true });
    if (!selected) return;
    const filePaths = Array.isArray(selected) ? selected : [selected];
    await uploadPaths(filePaths);
  };

  const uploadPaths = async (filePaths: string[]) => {
    setBusy(true);
    setProgress(0);
    setFailures([]);
    try {
      const report: UploadReport = await uploadGalleryPhotos(galleryId, accessToken, filePaths);
      const sb = await getSupabase();
      const failures = report.failed.map((f) => `${f.path}: ${f.reason}`);
      for (const p of report.photos) {
        const { error } = await sb.from('photos').insert({
          gallery_id: galleryId,
          storage_path: p.storage_path,
          thumb_path: p.thumb_path,
          filename: p.filename,
          width: p.width,
          height: p.height,
          size_bytes: p.size_bytes,
          mime: p.mime,
        });
        if (error) {
          failures.push(`${p.filename}: ${error.message}`);
        }
      }
      setFailures(failures);
      setProgress(100);
    } catch (err) {
      setFailures([err instanceof Error ? err.message : String(err)]);
    } finally {
      setBusy(false);
    }
  };

  // Auto-upload pre-selected paths once per distinct set (library / folder share).
  useEffect(() => {
    if (!preSelectedPaths || preSelectedPaths.length === 0) return;
    if (busy) return;
    const signature = preSelectedPaths.join('\n');
    if (uploadedSignature.current === signature) return;
    uploadedSignature.current = signature;
    void uploadPaths(preSelectedPaths);
    // `uploadPaths` is recreated on every render; listing it would re-fire this
    // effect on each render. It only reads the values already listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preSelectedPaths, galleryId, accessToken, busy]);

  return (
    <div className="flex flex-col gap-2 p-4">
      {!preSelectedPaths && (
        <button
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-60"
          onClick={() => void pick()}
          disabled={busy}
        >
          {busy ? t('share.uploading') : t('share.uploadPhotos')}
        </button>
      )}
      {preSelectedPaths && (
        <p className="text-sm">{t('share.photosReady', { count: preSelectedPaths.length })}</p>
      )}
      <p className="text-sm">{t('share.progress', { percent: progress })}</p>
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
