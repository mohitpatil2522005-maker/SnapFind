//! People & faces view: turn face search on, index the library, browse the
//! people SnapFind found, name them, and see every photo of one face.
//!
//! All inference happens on this PC (InsightFace buffalo_l through ONNX Runtime Web);
//! the Rust side only stores descriptors. The feature stays opt-in because face
//! templates are biometric data — hence the switch and "Delete face index".

import React, { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import type { FacePerson, ImageRecord } from '@/lib/db/types';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { DownloadIcon, FaceIcon, ShareIcon, TrashIcon } from '@/components/ui/icons';
import { openShareChooser } from '@/state/share-chooser';
import { setSetting } from '@/tauri/commands';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import { listenFaceLoadEngine } from '@/tauri/events';
import {
  autoLoadFaceEngine,
  clearFaceIndex,
  clearFaceResults,
  closePerson,
  deletePerson,
  downloadFaceModels,
  faces$,
  loadFaceEngine,
  loadPeople,
  openPerson,
  rebuildPeople,
  refreshFaceModels,
  refreshFaceStatus,
  renamePerson,
  setFaceSearchEnabled,
  startFaceScan,
  stopFaceScan,
  unloadFaceEngine,
} from '@/state/faces';
import { FaceThumb } from './FaceThumb';

export interface FacesViewProps {
  onOpenImage: (image: ImageRecord) => void;
  /** Bumped when the library grows, so People can refresh. */
  refreshToken?: number;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FacesView({ onOpenImage, refreshToken }: FacesViewProps) {
  const { t } = useI18n();
  const enabled = useSelector(() => faces$.enabled.get());
  const status = useSelector(() => faces$.status.get());
  const models = useSelector(() => faces$.models.get());
  const engineLoading = useSelector(() => faces$.engineLoading.get());
  const engineReady = useSelector(() => faces$.engineReady.get());
  const scanning = useSelector(() => faces$.scanning.get());
  const sessionScanned = useSelector(() => faces$.sessionScanned.get());
  const sessionFaces = useSelector(() => faces$.sessionFaces.get());
  const people = useSelector(() => faces$.people.get());
  const peopleLoading = useSelector(() => faces$.peopleLoading.get());
  const openPersonId = useSelector(() => faces$.openPersonId.get());
  const openPersonName = useSelector(() => faces$.openPersonName.get());
  const personImages = useSelector(() => faces$.personImages.get());
  const personLoading = useSelector(() => faces$.personLoading.get());
  const results = useSelector(() => faces$.results.get());
  const resultsLoading = useSelector(() => faces$.resultsLoading.get());
  const resultsFaceId = useSelector(() => faces$.resultsFaceId.get());
  const error = useSelector(() => faces$.error.get());
  const notice = useSelector(() => faces$.notice.get());

  const [filter, setFilter] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  // Similarity threshold for "same person" (0.20–0.70).
  const [draftThreshold, setDraftThreshold] = useState(0.36);
  const [savingThreshold, setSavingThreshold] = useState(false);

  useEffect(() => {
    void refreshFaceStatus();
    // Load the files that are already on disk; nothing is downloaded here.
    void autoLoadFaceEngine();
    void refreshFaceModels();
  }, []);

  useEffect(() => {
    // Settings is a second webview with its own state: if the user downloaded or
    // deleted the models there, this window only learns about it on focus.
    const onFocus = (): void => {
      // Read the switch *before* deciding to load: `refreshFaceStatus` is
      // asynchronous, so asking for the engine at the same time used the old
      // value and left the engine unloaded.
      void refreshFaceStatus().then(() => autoLoadFaceEngine());
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // "Load models" in the Settings window asks the library window to build its
  // own engine — that is the window the People view runs in.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void listenFaceLoadEngine(() => {
      void refreshFaceModels().then(() => loadFaceEngine());
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // The "click again to confirm" state must not stick around forever.
  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (enabled) void loadPeople();
  }, [enabled, refreshToken]);

  useEffect(() => {
    if (status) setDraftThreshold(status.threshold);
  }, [status]);

  const scanned = status?.scannedImages ?? 0;
  const total = status?.totalImages ?? 0;
  const progress = total > 0 ? scanned / total : 0;
  // 99 % until both files are verified, so the bar never claims a finished
  // download while the recognizer is still streaming.
  const downloadPercent = models.ready ? 100 : Math.min(99, Math.floor(models.progress * 100));

  const visiblePeople = people.filter((person) => {
    if (filter.trim().length === 0) return true;
    return (person.name ?? '').toLowerCase().includes(filter.trim().toLowerCase());
  });

  return (
    <div className="flex flex-col gap-4 pb-6" data-testid="faces-view">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <FaceIcon className="size-4" />
              {t('face.title')}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('face.subtitle')}</p>
          </div>
          <Switch
            checked={enabled}
            className="text-slate-600 dark:text-slate-300"
            onChange={(checked) => void setFaceSearchEnabled(checked)}
            label={t('face.enable')}
          />
        </div>

        {!enabled ? (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            {t('face.disabledHint')}
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            {/* Models ------------------------------------------------------ */}
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {t('face.models.title')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('face.models.desc')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="text-xs text-slate-500 dark:text-slate-400"
                    data-testid="face-engine-status"
                  >
                    {engineLoading
                      ? t('face.models.loading')
                      : engineReady
                        ? t('face.models.loaded')
                        : models.ready
                          ? t('face.models.installed')
                          : models.checked
                            ? t('face.models.size', { size: formatMb(models.totalBytes) })
                            : t('face.models.checking')}
                  </span>
                  {!models.ready ? (
                    <Button
                      size="sm"
                      disabled={models.downloading}
                      data-testid="download-face-models"
                      onClick={() => void downloadFaceModels()}
                    >
                      <DownloadIcon className="size-4" />
                      {models.downloading
                        ? t('face.models.downloading')
                        : t('face.models.download')}
                    </Button>
                  ) : engineReady ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid="unload-face-models"
                      onClick={unloadFaceEngine}
                    >
                      {t('face.models.unload')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={engineLoading}
                      data-testid="load-face-models"
                      onClick={() => void loadFaceEngine()}
                    >
                      {t('face.models.load')}
                    </Button>
                  )}
                </div>
              </div>
              {models.downloading || (!models.ready && models.progress > 0) ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-[width]"
                    style={{ width: `${downloadPercent}%` }}
                  />
                </div>
              ) : null}
              {models.error ? (
                <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{models.error}</p>
              ) : null}
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                {t('face.models.license')}
              </p>
            </div>

            {/* Indexer ----------------------------------------------------- */}
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {t('face.scan.title')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('face.scan.progress', { scanned, total })}
                    {status ? ` · ${t('face.scan.faces', { count: status.faces })}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {status?.pendingImages ? (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {t('face.scan.pending', { count: status.pendingImages })}
                    </span>
                  ) : null}
                  <Button
                    size="sm"
                    variant={scanning ? 'secondary' : 'primary'}
                    data-testid="scan-faces"
                    disabled={!scanning && !models.ready}
                    onClick={() => (scanning ? stopFaceScan() : void startFaceScan())}
                  >
                    {scanning ? t('face.scan.stop') : t('face.scan.start')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={scanning || peopleLoading}
                    data-testid="rebuild-people"
                    onClick={() => void rebuildPeople()}
                  >
                    {t('face.people.rebuild')}
                  </Button>
                </div>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-[width]"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                {!models.ready
                  ? t('face.modelsNeeded')
                  : scanning || engineLoading
                    ? t('face.scan.running', { scanned: sessionScanned, faces: sessionFaces })
                    : t('face.scan.idle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                {t('face.threshold.label')}
                <input
                  type="range"
                  min={0.2}
                  max={0.7}
                  step={0.01}
                  value={draftThreshold}
                  data-testid="face-threshold"
                  aria-label={t('face.threshold.label')}
                  onChange={(event) => setDraftThreshold(Number(event.target.value))}
                  className="w-40 accent-indigo-600"
                />
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  {draftThreshold.toFixed(2)}
                </span>
              </label>
              <Button
                size="sm"
                variant="secondary"
                data-testid="apply-threshold"
                disabled={savingThreshold || draftThreshold === status?.threshold}
                onClick={() => {
                  setSavingThreshold(true);
                  void setSetting('face_person_threshold', draftThreshold.toFixed(2))
                    .then(() => rebuildPeople())
                    .then(() => refreshFaceStatus())
                    .finally(() => setSavingThreshold(false));
                }}
              >
                {t('face.threshold.apply')}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="danger"
                data-testid="clear-face-index"
                onClick={() => {
                  // Tauri webviews have no window.confirm(); ask in two steps.
                  if (!confirmClear) {
                    setConfirmClear(true);
                    return;
                  }
                  setConfirmClear(false);
                  void clearFaceIndex();
                }}
              >
                <TrashIcon className="size-4" />
                {confirmClear ? t('face.clear.confirm') : t('face.clear.button')}
              </Button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('face.clear.desc')}
              </span>
            </div>
          </div>
        )}
      </section>

      {notice ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
          {t(notice as MessageKey)}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {/* Same-person results ---------------------------------------------- */}
      {resultsFaceId !== null || resultsLoading ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('face.results.title', { count: results.length })}
            </h2>
            <Button size="sm" variant="ghost" onClick={clearFaceResults}>
              {t('face.results.clear')}
            </Button>
          </div>
          {resultsLoading ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {t('face.results.loading')}
            </p>
          ) : results.length === 0 ? (
            // A search that finds nothing must still say so, otherwise the click
            // on a face chip looks like it did nothing at all.
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {t('face.results.empty')}
            </p>
          ) : (
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {results.map((match) => (
                <li key={match.faceId}>
                  <button
                    type="button"
                    className="group flex w-full flex-col gap-1 text-left"
                    onClick={() => onOpenImage(match.image)}
                  >
                    <PhotoTile image={match.image} />
                    <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {t('face.results.similarity', {
                        value: `${Math.round(match.similarity * 100)}%`,
                      })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* People ------------------------------------------------------------ */}
      {enabled ? (
        openPersonId ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <PersonHeader
              personId={openPersonId}
              name={openPersonName}
              onBack={closePerson}
              onDeleted={() => void deletePerson(openPersonId)}
              onShare={
                personImages.length > 0
                  ? () =>
                      openShareChooser(
                        personImages.map((img) => img.filePath),
                        openPersonName ?? '',
                      )
                  : undefined
              }
            />
            {personLoading ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {t('face.people.loading')}
              </p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {personImages.map((image) => (
                  <li key={image.id}>
                    <PersonPhoto image={image} onOpen={() => onOpenImage(image)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('face.people.title', { count: people.length })}
              </h2>
              <input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder={t('face.people.filter')}
                aria-label={t('face.people.filter')}
                className="w-40 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              />
            </div>
            {people.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {peopleLoading ? t('face.people.loading') : t('face.people.empty')}
              </p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {visiblePeople.map((person) => (
                  <li key={person.id}>
                    <PersonCardMemo person={person} onOpen={openPerson} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      ) : null}
    </div>
  );
}

function PersonCard({
  person,
  onOpen,
}: {
  person: FacePerson;
  /** Takes the person, so the card list can pass one stable callback. */
  onOpen: (person: FacePerson) => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => onOpen(person)}
      data-testid="person-card"
      className="group flex w-full flex-col gap-1 text-left"
    >
      {person.cover ? (
        <FaceThumb
          imageId={person.cover.imageId || (person.coverImageId ?? '')}
          box={person.cover}
          className="aspect-square w-full rounded-xl border border-slate-200 dark:border-slate-800"
          alt={person.name ?? t('face.people.unnamed')}
        />
      ) : (
        <span className="flex aspect-square w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-800">
          <FaceIcon className="size-6" />
        </span>
      )}
      <span
        className={cn(
          'truncate text-xs font-medium',
          person.name ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500',
        )}
      >
        {person.name ?? t('face.people.unnamed')}
      </span>
      <span className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('face.people.photos', { count: person.images })}
      </span>
    </button>
  );
}

const PersonCardMemo = React.memo(PersonCard);

function PersonHeader({
  personId,
  name,
  onBack,
  onDeleted,
  onShare,
}: {
  personId: string;
  name: string;
  onBack: () => void;
  onDeleted: () => void;
  onShare?: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(name);

  useEffect(() => {
    setDraft(name);
  }, [name, personId]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          {t('face.people.back')}
        </Button>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label={t('face.people.nameLabel')}
          placeholder={t('face.people.unnamed')}
          className="w-44 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        />
        <Button
          size="sm"
          data-testid="save-person-name"
          disabled={draft.trim().length === 0 || draft.trim() === (name ?? '')}
          onClick={() => void renamePerson(personId, draft)}
        >
          {t('face.people.save')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onShare ? (
          <Button size="sm" variant="secondary" data-testid="share-person-photos" onClick={onShare}>
            <ShareIcon className="size-4" />
            {t('share.faceToGallery')}
          </Button>
        ) : null}
        <Button size="sm" variant="danger" data-testid="delete-person" onClick={onDeleted}>
          <TrashIcon className="size-4" />
          {t('face.people.delete')}
        </Button>
      </div>
    </div>
  );
}

/** 256px library thumbnail (cheaper than a full-size data URL per tile). */
function PhotoTile({ image }: { image: ImageRecord }) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadThumbnail(image.id).then((url) => {
      if (!cancelled) setThumbnail(url);
    });
    return () => {
      cancelled = true;
    };
  }, [image.id]);

  return thumbnail ? (
    <img
      src={thumbnail}
      alt={image.filePath}
      loading="lazy"
      className="aspect-square w-full rounded-xl border border-slate-200 object-cover dark:border-slate-800"
    />
  ) : (
    <span className="flex aspect-square w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-800">
      <FaceIcon className="size-5" />
    </span>
  );
}

function PersonPhoto({ image, onOpen }: { image: ImageRecord; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex w-full flex-col gap-1 text-left">
      <PhotoTile image={image} />
      <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
        {image.filePath.split(/[\\/]/).pop()}
      </span>
    </button>
  );
}
