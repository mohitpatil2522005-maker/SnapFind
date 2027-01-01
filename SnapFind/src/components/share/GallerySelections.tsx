import { useState } from 'react';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';

import { Button } from '@/components/ui/button';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FolderOpenIcon,
  UsersIcon,
} from '@/components/ui/icons';
import { useI18n } from '@/lib/i18n';
import {
  buildSelectedFilenamesList,
  buildSelectionsCsv,
  countUniqueSelectedPhotos,
  type GallerySelectionGroup,
} from '@/lib/share/gallery';
import {
  copyClientSelectedOriginals,
  exportSelectionsCsv,
  type GallerySelectionGroupDetail,
} from '@/tauri/share';

export interface GallerySelectionsProps {
  galleryId: string;
  galleryTitle: string;
  accessToken: string;
  selections: GallerySelectionGroupDetail[];
  onRefresh?: () => void;
}

export function GallerySelections({
  galleryId,
  galleryTitle,
  accessToken,
  selections,
  onRefresh,
}: GallerySelectionsProps) {
  const { t } = useI18n();
  const [copiedNames, setCopiedNames] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const normalizedGroups: GallerySelectionGroup[] = selections.map((g) => ({
    visitorFingerprint: g.visitorFingerprint,
    clientName: g.clientName,
    selectedAt: g.selectedAt,
    photos: g.photos.map((p) => ({
      photoId: p.photoId,
      filename: p.filename,
      storagePath: p.storagePath,
      chapterName: p.chapterName,
      updatedAt: p.updatedAt,
    })),
  }));

  const uniqueCount = countUniqueSelectedPhotos(normalizedGroups);
  const clientCount = selections.length;

  const handleCopyFilenames = async () => {
    const names = buildSelectedFilenamesList(normalizedGroups);
    const text = names.join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNames(true);
      setTimeout(() => setCopiedNames(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  const handleExportCsv = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const safeTitle = (galleryTitle || 'gallery').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
      let destPath: string | null = null;
      try {
        const picked = await openFileDialog({
          directory: true,
          title: t('share.exportSelectionsCsv'),
        });
        if (typeof picked === 'string' && picked) {
          destPath = `${picked}/${safeTitle}-selections.csv`;
        }
      } catch {
        // Fall back to browser download below.
      }
      if (destPath) {
        const count = await exportSelectionsCsv(galleryId, accessToken, destPath);
        setNotice(`${count} → ${destPath}`);
      } else if (typeof document !== 'undefined') {
        const csv = buildSelectionsCsv(normalizedGroups);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeTitle}-selections.csv`;
        a.click();
        URL.revokeObjectURL(url);
        setNotice(`${safeTitle}-selections.csv`);
      }
    } catch {
      // Cancelled or unavailable.
    } finally {
      setBusy(false);
    }
  };

  const handleCopyOriginals = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const dest = await openFileDialog({
        directory: true,
        title: t('share.chooseDestination'),
      });
      if (typeof dest === 'string' && dest) {
        const res = await copyClientSelectedOriginals(galleryId, accessToken, dest);
        setNotice(`${res.copied} → ${res.destinationDir}`);
      }
    } catch {
      // Cancelled or unavailable.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UsersIcon className="size-4 text-sf-accent" />
          <h3 className="text-base font-semibold">{t('share.tabSelections')}</h3>
        </div>
        {onRefresh ? (
          <Button variant="secondary" size="sm" onClick={onRefresh}>
            {t('qr.resume')}
          </Button>
        ) : null}
      </div>

      {selections.length === 0 ? (
        <p className="text-sm text-sf-muted">{t('share.clientPicksEmpty')}</p>
      ) : (
        <>
          <p className="text-sm font-medium text-sf-secondary">
            {t('share.selectedByClients', {
              count: uniqueCount,
              clients: clientCount,
            })}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleCopyFilenames()}
            >
              {copiedNames ? (
                <CheckIcon className="size-3.5 text-sf-positive" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              {copiedNames ? t('share.copied') : t('share.copySelectedFilenames')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleExportCsv()}
            >
              <DownloadIcon className="size-3.5" />
              {t('share.exportSelectionsCsv')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => void handleCopyOriginals()}
            >
              <FolderOpenIcon className="size-3.5" />
              {t('share.copySelectedOriginals')}
            </Button>
          </div>

          {notice ? <p className="text-xs text-sf-positive">{notice}</p> : null}

          <div className="space-y-3">
            {selections.map((group) => (
              <div
                key={group.visitorFingerprint}
                className="rounded-xl border border-sf-line bg-sf-field p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-sf-text">
                    {group.clientName?.trim() || 'Client'}
                  </span>
                  <span className="text-xs text-sf-muted">{group.photos.length}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.photos.map((photo) => (
                    <span
                      key={photo.photoId}
                      className="rounded-md border border-sf-line bg-sf-card px-2 py-0.5 font-mono text-xs text-sf-secondary"
                    >
                      {photo.filename}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
