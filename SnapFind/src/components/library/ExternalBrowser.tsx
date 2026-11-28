//! "Photos on this PC" — read-only browsing of a pendrive, another drive or any
//! local folder, without importing anything first.
//!
//! Opening a photo gives three actions: search the library by that photo
//! (visual query), add just that photo to the library, or add the whole folder.
//! The files themselves are never moved or modified.

import { useEffect, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Button } from '@/components/ui/button';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { getExternalDataUrl, getExternalThumbnail } from '@/tauri/commands';
import {
  addFolderToLibrary,
  addSelectedToLibrary,
  browseExternal,
  browseUp,
  closeExternalBrowser,
  external$,
  openExternalBrowser,
  searchByExternalPhoto,
  selectExternalImage,
} from '@/state/external';
import type { ExternalImage, PhotoLocationKind } from '@/lib/db/types';
import { DriveIcon } from '@/components/ui/icons';
import { PendriveBrowser } from './PendriveBrowser';

const KIND_LABEL: Record<PhotoLocationKind, MessageKey> = {
  drive: 'external.kind.drive',
  removable: 'external.kind.removable',
  pictures: 'external.kind.pictures',
  desktop: 'external.kind.desktop',
  downloads: 'external.kind.downloads',
};

function ExternalThumb({ image, onOpen }: { image: ExternalImage; onOpen: () => void }) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void getExternalThumbnail(image.path)
        .then((dataUrl) => {
          if (!cancelled) setThumbnail(dataUrl);
        })
        .catch(() => {
          if (!cancelled) setThumbnail(null);
        });
    };
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        load();
        // One read per card: the callback used to fire again on every scroll.
        observer.disconnect();
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [image.path]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      title={image.path}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={image.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            …
          </div>
        )}
      </div>
      <p className="truncate px-2 py-1 text-[11px] text-slate-500 dark:text-slate-400">
        {image.name}
      </p>
    </button>
  );
}

function ExternalPreview() {
  const { t, fmt } = useI18n();
  const selected = useSelector(() => external$.selected.get());
  const importing = useSelector(() => external$.importing.get());
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setPreview(null);
    setError(null);
    void getExternalDataUrl(selected.path)
      .then((dataUrl) => {
        if (!cancelled) setPreview(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setError(t('external.previewFailed'));
      });
    return () => {
      cancelled = true;
    };
  }, [selected, t]);

  if (!selected) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={selected.name}
      data-testid="external-preview"
      className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/70 p-4"
    >
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-auto rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {selected.name}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {fmt.bytes(selected.size)}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('external.close')}
            onClick={() => selectExternalImage(null)}
            className="rounded p-1 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-slate-200"
          >
            ✕
          </button>
        </div>

        <div className="flex min-h-[12rem] items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
          {preview ? (
            <img src={preview} alt={selected.name} className="max-h-[55vh] w-auto object-contain" />
          ) : (
            <span role="status" className="text-sm text-slate-500 dark:text-slate-400">
              {error ?? t('external.loading')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            data-testid="external-add-photo"
            disabled={importing}
            onClick={() => void addSelectedToLibrary()}
          >
            {t('external.addPhoto')}
          </Button>
          <Button
            size="sm"
            data-testid="external-search-photo"
            onClick={() => void searchByExternalPhoto()}
          >
            {t('external.searchPhoto')}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface ExternalBrowserProps {
  /**
   * "Use for copy" from the removable-drives panel: copy the photos selected in
   * the library to this drive. Optional so the dialog also works on its own.
   */
  onUseDriveForCopy?: (path: string) => void;
}

export function ExternalBrowser({ onUseDriveForCopy }: ExternalBrowserProps = {}) {
  const { t } = useI18n();
  const open = useSelector(() => external$.open.get());
  const locations = useSelector(() => external$.locations.get());
  const folder = useSelector(() => external$.folder.get());
  const folders = useSelector(() => external$.folders.get());
  const images = useSelector(() => external$.images.get());
  const total = useSelector(() => external$.total.get());
  const loading = useSelector(() => external$.loading.get());
  const error = useSelector(() => external$.error.get());
  const importing = useSelector(() => external$.importing.get());
  const importingFolder = useSelector(() => external$.importingFolder.get());

  if (!open) return null;

  const chooseFolder = async (): Promise<void> => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      title: t('external.chooseFolder'),
    });
    if (typeof picked === 'string') await browseExternal(picked);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="external-browser-title"
      data-testid="external-browser"
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col gap-3 overflow-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="external-browser-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {t('external.title')}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('external.desc')}</p>
          </div>
          <button
            type="button"
            aria-label={t('copy.cancel')}
            onClick={closeExternalBrowser}
            className="rounded p-1 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-slate-200"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {locations.map((location) => (
            <button
              key={location.path}
              type="button"
              data-testid={`external-location-${location.label}`}
              onClick={() => void browseExternal(location.path)}
              title={location.path}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                location.path === folder
                  ? 'border-indigo-500 bg-indigo-500 text-white'
                  : 'border-slate-300 text-slate-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-300',
              )}
            >
              {location.label}
              <span className="ml-1 opacity-70">{t(KIND_LABEL[location.kind])}</span>
            </button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => void chooseFolder()}>
            {t('external.chooseFolder')}
          </Button>
        </div>

        {/* Drives with free space (the panel that used to be a second header
            button): open a drive here, or send the selected photos to it. */}
        <details
          className="group rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700"
          data-testid="external-drives-panel"
        >
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>
              <DriveIcon className="mr-1 inline size-3.5 align-[-2px]" />
              {t('external.drivesPanel')}
            </span>
            <span className="text-slate-400 group-open:hidden">▾</span>
            <span className="hidden text-slate-400 group-open:inline">▴</span>
          </summary>
          <div className="mt-2">
            <PendriveBrowser
              showOnlyRemovable
              onOpenDrive={(path) => void browseExternal(path)}
              onSelectAsDestination={onUseDriveForCopy}
            />
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void browseUp()}
            disabled={loading || !external$.parent.get()}
          >
            ↑ {t('external.up')}
          </Button>
          <span
            data-testid="external-folder"
            className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400"
            title={folder ?? undefined}
          >
            {folder ?? t('external.noFolder')}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t('external.total', { count: total })}
          </span>
          <Button
            size="sm"
            variant="secondary"
            data-testid="external-add-folder"
            disabled={importing || !folder}
            onClick={() => void addFolderToLibrary(folder)}
          >
            {importing && importingFolder ? t('external.adding') : t('external.addFolder')}
          </Button>
        </div>

        {folders.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {folders.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => void browseExternal(sub)}
                className="max-w-[14rem] truncate rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-300"
              >
                📁 {sub.split(/[\\/]/).filter(Boolean).slice(-1)[0]}
              </button>
            ))}
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {t('external.error', { message: error })}
          </p>
        ) : null}

        {loading ? (
          <p role="status" className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {t('external.loading')}
          </p>
        ) : images.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {t('external.empty')}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((image) => (
              <ExternalThumb
                key={image.path}
                image={image}
                onOpen={() => selectExternalImage(image)}
              />
            ))}
          </div>
        )}

        {total > images.length ? (
          <p className="text-center text-[11px] text-slate-400">
            {t('external.showing', { shown: images.length, total })}
          </p>
        ) : null}
        <p className="text-center text-[11px] text-slate-400">{t('external.readOnly')}</p>

        <ExternalPreview />
      </div>
    </div>
  );
}

/**
 * Header button that opens the browser (kept here so the icon + label live
 * together). Icon-only like the rest of the header toolbar: the visible text
 * lives in the tooltip and the accessible name, not in the row.
 */
export function OpenExternalBrowserButton() {
  const { t } = useI18n();
  return (
    <Button
      size="sm"
      variant="secondary"
      data-testid="open-external-browser"
      aria-label={t('external.open')}
      onClick={() => void openExternalBrowser()}
      title={t('external.openHint')}
      className="size-9 shrink-0 px-0"
    >
      <DriveIcon className="size-4" />
    </Button>
  );
}
