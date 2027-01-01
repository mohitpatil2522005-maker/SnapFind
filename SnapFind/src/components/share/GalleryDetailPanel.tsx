import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { QrIcon, TrashIcon } from '@/components/ui/icons';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { getSupabase } from '@/lib/supabase';
import { buildGalleryShareUrl, type GalleryRecord } from '@/lib/share/gallery';
import {
  deleteGalleryPhoto,
  getGalleryDetails,
  updateGallerySettings,
  type GalleryDetails,
} from '@/tauri/share';
import { GalleryQr } from './GalleryQr';
import { GallerySelections } from './GallerySelections';
import { GalleryUpload } from './GalleryUpload';
import { normalizeGalleryRow } from './GalleryList';

export type GalleryDetailTab = 'upload' | 'selections' | 'photos' | 'settings';

export interface GalleryDetailPanelProps {
  gallery: GalleryRecord;
  accessToken: string;
  supabaseUrl: string;
  pendingUploadPaths?: string[];
  requireConfirmation?: boolean;
  onGalleryUpdated?: (gallery: GalleryRecord) => void;
  onPendingConsumed?: () => void;
}

export function GalleryDetailPanel({
  gallery,
  accessToken,
  supabaseUrl,
  pendingUploadPaths,
  requireConfirmation = false,
  onGalleryUpdated,
  onPendingConsumed,
}: GalleryDetailPanelProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<GalleryDetailTab>(() =>
    pendingUploadPaths && pendingUploadPaths.length > 0 ? 'upload' : 'settings',
  );
  const [details, setDetails] = useState<GalleryDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Editable settings state
  const [studioName, setStudioName] = useState(gallery.studioName ?? '');
  const [description, setDescription] = useState(gallery.description ?? '');
  const [welcomeMessage, setWelcomeMessage] = useState(gallery.customMessage ?? '');
  const [pin, setPin] = useState('');
  const [allowDownload, setAllowDownload] = useState(gallery.downloadAllowed ?? true);
  const [allowSelection, setAllowSelection] = useState(gallery.selectionEnabled ?? true);
  const [selectionLimit, setSelectionLimit] = useState(
    gallery.selectionLimit ? String(gallery.selectionLimit) : '',
  );
  const [watermarkEnabled, setWatermarkEnabled] = useState(Boolean(gallery.watermarkEnabled));
  const [isActive, setIsActive] = useState(gallery.isActive !== false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const shareUrl = gallery.slug ? buildGalleryShareUrl(supabaseUrl, gallery.slug) : '';

  useEffect(() => {
    setStudioName(gallery.studioName ?? '');
    setDescription(gallery.description ?? '');
    setWelcomeMessage(gallery.customMessage ?? '');
    setAllowDownload(gallery.downloadAllowed ?? true);
    setAllowSelection(gallery.selectionEnabled ?? true);
    setSelectionLimit(gallery.selectionLimit ? String(gallery.selectionLimit) : '');
    setWatermarkEnabled(Boolean(gallery.watermarkEnabled));
    setIsActive(gallery.isActive !== false);
    setPin('');
  }, [gallery]);

  const loadDetails = async () => {
    setLoadingDetails(true);
    try {
      const res = await getGalleryDetails(gallery.id, accessToken);
      setDetails(res);
    } catch {
      // Fallback direct Supabase query if Tauri invoke isn't available (e.g. browser test).
      try {
        const supabase = await getSupabase();
        const [pRes, sRes] = await Promise.all([
          supabase.from('photos').select('*').eq('gallery_id', gallery.id),
          supabase.from('selections').select('*').eq('gallery_id', gallery.id),
        ]);
        const rawPhotos = Array.isArray(pRes.data) ? pRes.data : [];
        const rawSelections = Array.isArray(sRes.data) ? sRes.data : [];
        setDetails({
          id: gallery.id,
          slug: gallery.slug,
          title: gallery.title,
          description: gallery.description ?? null,
          studioName: gallery.studioName ?? null,
          customMessage: gallery.customMessage ?? null,
          expiresAt: gallery.expiresAt ?? null,
          isActive: gallery.isActive !== false,
          downloadAllowed: gallery.downloadAllowed !== false,
          selectionEnabled: gallery.selectionEnabled !== false,
          selectionLimit: gallery.selectionLimit ?? null,
          watermarkEnabled: Boolean(gallery.watermarkEnabled),
          hasPin: Boolean(gallery.hasPin),
          photos: rawPhotos.map((r: Record<string, unknown>) => ({
            id: String(r.id ?? ''),
            galleryId: gallery.id,
            storagePath: String(r.storage_path ?? ''),
            thumbPath: (r.thumb_path as string | null | undefined) ?? null,
            filename: (r.filename as string | null | undefined) ?? null,
            width: (r.width as number | null | undefined) ?? null,
            height: (r.height as number | null | undefined) ?? null,
            sizeBytes: (r.file_size_bytes as number | null | undefined) ?? null,
            mime: (r.mime as string | null | undefined) ?? null,
            chapterName: (r.chapter_name as string | null | undefined) ?? null,
            sortOrder: (r.sort_order as number | null | undefined) ?? null,
            createdAt: (r.created_at as string | null | undefined) ?? null,
          })),
          selections: rawSelections.map((r: Record<string, unknown>) => ({
            visitorFingerprint: String(r.visitor_fingerprint ?? r.id ?? ''),
            clientName: (r.client_name as string | null | undefined) ?? null,
            selectedAt: (r.created_at as string | null | undefined) ?? null,
            photos: [],
          })),
        });
      } catch {
        // Offline or unconfigured.
      }
    } finally {
      setLoadingDetails(false);
    }
  };

  useEffect(() => {
    void loadDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gallery.id, accessToken]);

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const parsedLimit = selectionLimit.trim()
        ? Number.parseInt(selectionLimit.trim(), 10)
        : undefined;
      const payload = {
        studioName: studioName.trim() || undefined,
        description: description.trim() || undefined,
        customMessage: welcomeMessage.trim() || undefined,
        pin: pin.trim() || undefined,
        downloadAllowed: allowDownload,
        selectionEnabled: allowSelection,
        selectionLimit:
          Number.isFinite(parsedLimit) && parsedLimit && parsedLimit > 0 ? parsedLimit : undefined,
        watermarkEnabled,
        isActive,
      };
      try {
        const updatedDetails = await updateGallerySettings(gallery.id, accessToken, payload);
        setDetails(updatedDetails);
      } catch {
        const supabase = await getSupabase();
        const { data } = await supabase
          .from('galleries')
          .update({
            studio_name: payload.studioName ?? null,
            description: payload.description ?? null,
            custom_message: payload.customMessage ?? null,
            ...(payload.pin ? { pin_hash: payload.pin } : {}),
            download_allowed: allowDownload,
            selection_enabled: allowSelection,
            selection_limit: payload.selectionLimit ?? null,
            watermark_enabled: watermarkEnabled,
            is_active: isActive,
          })
          .eq('id', gallery.id)
          .select()
          .single();
        if (data) {
          onGalleryUpdated?.(normalizeGalleryRow(data as Record<string, unknown>));
        }
      }
      onGalleryUpdated?.({
        ...gallery,
        studioName: studioName.trim() || null,
        description: description.trim() || null,
        customMessage: welcomeMessage.trim() || null,
        hasPin: payload.pin ? true : gallery.hasPin,
        downloadAllowed: allowDownload,
        selectionEnabled: allowSelection,
        selectionLimit: payload.selectionLimit ?? null,
        watermarkEnabled,
        isActive,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePhoto = async (
    photoId: string,
    storagePath: string,
    thumbPath: string | null,
  ) => {
    try {
      await deleteGalleryPhoto(gallery.id, photoId, storagePath, thumbPath, accessToken);
    } catch {
      const supabase = await getSupabase();
      await supabase.from('photos').delete().eq('id', photoId);
    }
    setDetails((prev) =>
      prev ? { ...prev, photos: prev.photos.filter((p) => p.id !== photoId) } : prev,
    );
  };

  const photoList = details?.photos ?? [];
  const selectionGroups = details?.selections ?? [];

  const tabs: ReadonlyArray<{ id: GalleryDetailTab; label: string; badge?: number }> = [
    { id: 'upload', label: t('share.tabUpload') },
    {
      id: 'selections',
      label: t('share.tabSelections'),
      badge: selectionGroups.length || undefined,
    },
    { id: 'photos', label: t('share.tabPhotos'), badge: photoList.length || undefined },
    { id: 'settings', label: t('share.tabSettings') },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-sf-line bg-sf-card p-1.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
              tab === item.id
                ? 'bg-sf-accent text-sf-on-accent'
                : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text'
            }`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  tab === item.id ? 'bg-white/20 text-sf-on-accent' : 'bg-sf-field text-sf-muted'
                }`}
              >
                {item.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'upload' ? (
        <GalleryUpload
          galleryId={gallery.id}
          accessToken={accessToken}
          galleryTitle={gallery.title}
          shareUrl={shareUrl}
          paths={pendingUploadPaths}
          requireConfirmation={requireConfirmation}
          onUploaded={() => {
            onPendingConsumed?.();
            void loadDetails();
          }}
        />
      ) : null}

      {tab === 'selections' ? (
        <GallerySelections
          galleryId={gallery.id}
          galleryTitle={gallery.title}
          accessToken={accessToken}
          selections={selectionGroups}
          onRefresh={() => void loadDetails()}
        />
      ) : null}

      {tab === 'photos' ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{t('share.tabPhotos')}</h3>
            <Button variant="secondary" size="sm" onClick={() => void loadDetails()}>
              {t('qr.resume')}
            </Button>
          </div>
          {loadingDetails ? (
            <p className="text-sm text-sf-muted">{t('share.preparing')}</p>
          ) : photoList.length === 0 ? (
            <p className="text-sm text-sf-muted">{t('share.uploadPhotos')}</p>
          ) : (
            <ul className="divide-y divide-sf-line rounded-xl border border-sf-line bg-sf-field">
              {photoList.map((photo) => (
                <li
                  key={photo.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono font-medium text-sf-text">
                      {photo.filename ?? photo.storagePath}
                    </p>
                    <p className="text-[11px] text-sf-muted">
                      {photo.chapterName ? `${photo.chapterName} · ` : ''}
                      {photo.width && photo.height ? `${photo.width}×${photo.height}` : ''}
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    aria-label={`${t('share.removePhoto')}: ${photo.filename ?? photo.id}`}
                    onClick={() =>
                      void handleDeletePhoto(photo.id, photo.storagePath, photo.thumbPath)
                    }
                  >
                    <TrashIcon className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === 'settings' ? (
        <div className="flex flex-col gap-4">
          {shareUrl ? (
            <GalleryQr
              url={shareUrl}
              title={gallery.title}
              studioName={studioName || gallery.studioName}
              pinHint={pin || (gallery.hasPin ? '••••' : null)}
              expiresAt={gallery.expiresAt}
            />
          ) : null}

          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="flex flex-col gap-3 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text"
          >
            <div className="flex items-center gap-2">
              <QrIcon className="size-4 text-sf-accent" />
              <h3 className="text-base font-semibold">{t('share.tabSettings')}</h3>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={studioName}
                onChange={(e) => setStudioName(e.target.value)}
                placeholder={t('share.studioNamePlaceholder')}
                aria-label={t('share.studioNamePlaceholder')}
                className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
              />
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                placeholder={t('share.pinPlaceholder')}
                aria-label={t('share.pinPlaceholder')}
                className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
              />
            </div>

            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('share.descriptionPlaceholder')}
              aria-label={t('share.descriptionPlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />

            <input
              type="text"
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              placeholder={t('share.customMessagePlaceholder')}
              aria-label={t('share.customMessagePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />

            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="number"
                min={1}
                value={selectionLimit}
                onChange={(e) => setSelectionLimit(e.target.value)}
                placeholder={t('share.selectionLimitPlaceholder')}
                aria-label={t('share.selectionLimitPlaceholder')}
                className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
              />
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant={isActive ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={() => setIsActive(true)}
                >
                  {t('share.activateGallery')}
                </Button>
                <Button
                  type="button"
                  variant={!isActive ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => setIsActive(false)}
                >
                  {t('share.pauseGallery')}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="flex items-center justify-between gap-2 text-xs text-sf-secondary">
                <span>{t('share.allowDownload')}</span>
                <Switch checked={allowDownload} onCheckedChange={setAllowDownload} />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-sf-secondary">
                <span>{t('share.allowSelection')}</span>
                <Switch checked={allowSelection} onCheckedChange={setAllowSelection} />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-sf-secondary">
                <span>{t('share.watermarkToggle')}</span>
                <Switch checked={watermarkEnabled} onCheckedChange={setWatermarkEnabled} />
              </label>
            </div>

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving}>
                {t('share.saveSettings')}
              </Button>
              {savedNotice ? (
                <span className="text-xs text-sf-positive">{t('share.copied')}</span>
              ) : null}
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
