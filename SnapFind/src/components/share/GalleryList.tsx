import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { PlusIcon, TrashIcon } from '@/components/ui/icons';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { getSupabase } from '@/lib/supabase';
import {
  buildGalleryShareUrl,
  computeExpiryIso,
  galleryStatus,
  generateUniqueSlug,
  type ExpiryPreset,
  type GalleryRecord,
} from '@/lib/share/gallery';
import { deleteGalleryWithStorage } from '@/tauri/share';

export interface GalleryListProps {
  galleries: GalleryRecord[];
  selectedId: string | null;
  userId: string;
  supabaseUrl: string;
  loading?: boolean;
  onSelect: (id: string) => void;
  onCreated: (gallery: GalleryRecord) => void;
  onDeleted: (id: string) => void;
  onUpdated?: (gallery: GalleryRecord) => void;
  onClose?: () => void;
}

export function GalleryList({
  galleries,
  selectedId,
  userId,
  supabaseUrl,
  loading = false,
  onSelect,
  onCreated,
  onDeleted,
  onUpdated,
  onClose,
}: GalleryListProps) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [title, setTitle] = useState('');
  const [studioName, setStudioName] = useState('');
  const [description, setDescription] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>('30d');
  const [pin, setPin] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowSelection, setAllowSelection] = useState(true);
  const [selectionLimit, setSelectionLimit] = useState('');
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setTitle('');
    setStudioName('');
    setDescription('');
    setWelcomeMessage('');
    setExpiryPreset('30d');
    setPin('');
    setAllowDownload(true);
    setAllowSelection(true);
    setSelectionLimit('');
    setWatermarkEnabled(false);
    setCreating(false);
    setAdvanced(false);
  };

  const createGallery = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const supabase = await getSupabase();
      const slug = generateUniqueSlug(trimmed);
      const expiresAt = computeExpiryIso(expiryPreset);
      const parsedLimit = selectionLimit.trim() ? Number.parseInt(selectionLimit.trim(), 10) : null;
      const cleanPin = pin.trim() ? pin.trim() : null;

      const payload: Record<string, unknown> = {
        user_id: userId,
        title: trimmed,
        slug,
        is_active: true,
        download_allowed: allowDownload,
        selection_enabled: allowSelection,
        pin_hash: cleanPin,
        expires_at: expiresAt,
        selection_limit:
          Number.isFinite(parsedLimit) && parsedLimit && parsedLimit > 0 ? parsedLimit : null,
        studio_name: studioName.trim() || null,
        description: description.trim() || null,
        custom_message: welcomeMessage.trim() || null,
        watermark_enabled: watermarkEnabled,
      };

      let inserted: GalleryRecord | null = null;
      const res = await supabase.from('galleries').insert(payload).select().single();
      if (res.error) {
        // Graceful fallback when running against an older DB without migration 0007 columns.
        const basicRes = await supabase
          .from('galleries')
          .insert({
            user_id: userId,
            title: trimmed,
            slug,
            is_active: true,
            download_allowed: allowDownload,
            selection_enabled: allowSelection,
            pin_hash: cleanPin,
            expires_at: expiresAt,
          })
          .select()
          .single();
        if (!basicRes.error && basicRes.data) {
          inserted = normalizeGalleryRow(basicRes.data);
        } else {
          inserted = {
            id: `g-${Date.now()}`,
            title: trimmed,
            slug,
            isActive: true,
            downloadAllowed: allowDownload,
            selectionEnabled: allowSelection,
            expiresAt,
            studioName: studioName.trim() || null,
            description: description.trim() || null,
            customMessage: welcomeMessage.trim() || null,
            selectionLimit:
              Number.isFinite(parsedLimit) && parsedLimit && parsedLimit > 0 ? parsedLimit : null,
            watermarkEnabled,
            hasPin: Boolean(cleanPin),
            createdAt: new Date().toISOString(),
          };
        }
      } else if (res.data) {
        inserted = normalizeGalleryRow(res.data);
      }

      if (inserted) {
        onCreated(inserted);
        resetForm();
      }
    } finally {
      setBusy(false);
    }
  };

  const removeGallery = async (galleryId: string) => {
    setBusy(true);
    try {
      await deleteGalleryWithStorage(galleryId);
      onDeleted(galleryId);
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (gallery: GalleryRecord) => {
    const nextActive = gallery.isActive === false;
    setBusy(true);
    try {
      const supabase = await getSupabase();
      await supabase.from('galleries').update({ is_active: nextActive }).eq('id', gallery.id);
      const updated: GalleryRecord = { ...gallery, isActive: nextActive };
      if (onUpdated) onUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (g: GalleryRecord): { label: string; tone: string } => {
    const st = galleryStatus(g);
    if (st === 'active') {
      return { label: t('share.statusActive'), tone: 'bg-sf-positive/15 text-sf-positive' };
    }
    if (st === 'expired') {
      return { label: t('share.statusExpired'), tone: 'bg-sf-danger/15 text-sf-danger' };
    }
    return { label: t('share.statusInactive'), tone: 'bg-sf-field text-sf-muted' };
  };

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('share.tabPhotos')}</h2>
        {onClose ? (
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('common.close')}
          </Button>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm text-sf-muted">{t('share.preparing')}</p>
      ) : galleries.length === 0 ? (
        <p className="text-sm text-sf-muted">{t('gallery.newTitlePlaceholder')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {galleries.map((gallery) => {
            const badge = statusLabel(gallery);
            const shareUrl = gallery.slug ? buildGalleryShareUrl(supabaseUrl, gallery.slug) : '';
            return (
              <li
                key={gallery.id}
                className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors ${
                  gallery.id === selectedId
                    ? 'border-sf-accent bg-sf-accent-soft/35'
                    : 'border-sf-line bg-sf-field/60 hover:bg-sf-card-hover'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelect(gallery.id)}
                    className="min-w-0 flex-1 text-start"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-sf-text">{gallery.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.tone}`}
                      >
                        {badge.label}
                      </span>
                      {gallery.hasPin ? (
                        <span className="rounded-full bg-sf-field px-2 py-0.5 text-[11px] text-sf-muted">
                          PIN
                        </span>
                      ) : null}
                    </div>
                    {gallery.studioName ? (
                      <p className="mt-0.5 truncate text-xs text-sf-muted">{gallery.studioName}</p>
                    ) : null}
                    {shareUrl ? (
                      <p className="mt-0.5 truncate text-xs text-sf-muted">{shareUrl}</p>
                    ) : null}
                  </button>
                  <div className="flex items-center gap-1.5">
                    {onUpdated ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void toggleStatus(gallery)}
                      >
                        {gallery.isActive === false
                          ? t('share.activateGallery')
                          : t('share.pauseGallery')}
                      </Button>
                    ) : null}
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      aria-label={t('gallery.delete')}
                      onClick={() => void removeGallery(gallery.id)}
                    >
                      <TrashIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {creating ? (
        <form
          className="flex flex-col gap-3 rounded-xl border border-sf-line bg-sf-field p-4"
          onSubmit={(e) => void createGallery(e)}
        >
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('gallery.newTitlePlaceholder')}
            aria-label={t('gallery.newTitlePlaceholder')}
            className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
          />

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={studioName}
              onChange={(e) => setStudioName(e.target.value)}
              placeholder={t('share.studioNamePlaceholder')}
              aria-label={t('share.studioNamePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <select
              value={expiryPreset}
              onChange={(e) => setExpiryPreset(e.target.value as ExpiryPreset)}
              aria-label={t('share.expiryLabel')}
              className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text"
            >
              <option value="7d">
                {t('share.expiryLabel')}: {t('share.expiry7d')}
              </option>
              <option value="15d">
                {t('share.expiryLabel')}: {t('share.expiry15d')}
              </option>
              <option value="30d">
                {t('share.expiryLabel')}: {t('share.expiry30d')}
              </option>
              <option value="never">
                {t('share.expiryLabel')}: {t('share.expiryNever')}
              </option>
            </select>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
              placeholder={t('share.pinPlaceholder')}
              aria-label={t('share.pinPlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <input
              type="number"
              min={1}
              value={selectionLimit}
              onChange={(e) => setSelectionLimit(e.target.value)}
              placeholder={t('share.selectionLimitPlaceholder')}
              aria-label={t('share.selectionLimitPlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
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

          <button
            type="button"
            className="self-start text-xs font-medium text-sf-accent hover:underline"
            onClick={() => setAdvanced((v) => !v)}
          >
            {advanced ? '−' : '+'} {t('share.descriptionPlaceholder')}
          </button>

          {advanced ? (
            <div className="flex flex-col gap-2">
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('share.descriptionPlaceholder')}
                aria-label={t('share.descriptionPlaceholder')}
                className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
              />
              <input
                type="text"
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                placeholder={t('share.customMessagePlaceholder')}
                aria-label={t('share.customMessagePlaceholder')}
                className="rounded-lg border border-sf-line bg-sf-card px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
              />
            </div>
          ) : null}

          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !title.trim()}>
              {t('gallery.create')}
            </Button>
            <Button type="button" variant="secondary" onClick={resetForm}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" className="self-start" onClick={() => setCreating(true)}>
          <PlusIcon className="size-4" />
          {t('gallery.create')}
        </Button>
      )}
    </div>
  );
}

export function normalizeGalleryRow(raw: Record<string, unknown>): GalleryRecord {
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? ''),
    slug: String(raw.slug ?? ''),
    description: (raw.description as string | null | undefined) ?? null,
    studioName: (raw.studio_name as string | null | undefined) ?? null,
    customMessage: (raw.custom_message as string | null | undefined) ?? null,
    expiresAt: (raw.expires_at as string | null | undefined) ?? null,
    isActive: raw.is_active === undefined ? true : Boolean(raw.is_active),
    downloadAllowed: raw.download_allowed === undefined ? true : Boolean(raw.download_allowed),
    selectionEnabled: raw.selection_enabled === undefined ? true : Boolean(raw.selection_enabled),
    selectionLimit: (raw.selection_limit as number | null | undefined) ?? null,
    watermarkEnabled: Boolean(raw.watermark_enabled),
    hasPin: Boolean(raw.has_pin ?? raw.pin_hash),
    createdAt: (raw.created_at as string | null | undefined) ?? null,
  };
}
