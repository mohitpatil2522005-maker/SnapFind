//! Photo groups: look-alike photos collected into named "folders" that exist
//! only inside SnapFind. Grouping runs on the visual embeddings the Jina
//! indexer already produces; nothing on disk is moved, renamed or copied.
//!
//! The user names every folder — that is the whole point: SnapFind asks "what
//! should this folder be called?" instead of inventing an opaque label.

import { useCallback, useEffect, useRef, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import {
  createSmartCollection,
  deleteSmartCollection,
  listSmartCollections,
  type SmartCollectionInfo,
} from '@/tauri/commands';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import type { GroupImage, ImageRecord, VisualGroup } from '@/lib/db/types';
import { useGroups } from '@/hooks/use-groups';
import { Button } from '@/components/ui/button';
import { LayersIcon, ShareIcon } from '@/components/ui/icons';
import { openShareChooser } from '@/state/share-chooser';
import { GroupNameDialog } from './GroupNameDialog';

export interface GroupsPanelProps {
  onOpenImage: (image: ImageRecord) => void;
  /** Changes when the library changes, so groups refresh after an import. */
  refreshToken?: number;
}

/** Auto-generated names look like "Group 3" — those still need a real name. */
function needsName(group: VisualGroup): boolean {
  return /^Group \d+$/.test(group.name.trim());
}

type DialogState = { mode: 'create' } | { mode: 'rename'; group: VisualGroup } | null;

function GroupThumb({
  image,
  onOpen,
  badge,
  action,
}: {
  image: ImageRecord;
  onOpen: (image: ImageRecord) => void;
  badge?: string;
  action?: { label: string; onClick: () => void };
}) {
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

  return (
    <figure className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => onOpen(image)}
        aria-label={`Open ${image.filePath}`}
        className="block aspect-square w-full bg-slate-100 dark:bg-slate-800"
      >
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`Thumbnail of ${image.filePath}`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            No preview
          </span>
        )}
      </button>
      {badge ? (
        <span className="absolute left-1.5 top-1.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
          {badge}
        </span>
      ) : null}
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="absolute right-1.5 top-1.5 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition-opacity hover:bg-rose-600 group-hover:opacity-100 focus-visible:opacity-100"
        >
          {action.label}
        </button>
      ) : null}
    </figure>
  );
}

/**
 * Smart collections: saved searches evaluated live against the library
 * (backend in db/collections.rs). Creating one from a name + search text
 * is the v1 surface; richer filters ride the same stored query_json.
 */
function SmartCollectionsSection() {
  const { t } = useI18n();
  const [collections, setCollections] = useState<SmartCollectionInfo[]>([]);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setCollections(await listSmartCollections());
    } catch {
      // Keep the last known list; the section is auxiliary to visual groups.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const create = (): void => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    setError(null);
    void createSmartCollection(trimmedName, {
      text: text.trim() || null,
      tags: [],
      sources: [],
    })
      .then(() => {
        setName('');
        setText('');
        return refresh();
      })
      .catch((cause: unknown) =>
        setError(
          t('common.error', {
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      );
  };

  const remove = (id: string): void => {
    void deleteSmartCollection(id)
      .then(refresh)
      .catch(() => undefined);
  };

  const fieldClass =
    'min-h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('smart.title')}
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('smart.desc')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t('smart.namePlaceholder')}
          aria-label={t('smart.namePlaceholder')}
          className={fieldClass}
        />
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('smart.textPlaceholder')}
          aria-label={t('smart.textPlaceholder')}
          className={fieldClass}
        />
        <Button
          size="sm"
          variant="secondary"
          data-testid="smart-create"
          disabled={!name.trim()}
          onClick={create}
        >
          {t('smart.create')}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}

      {collections.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('smart.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {collections.map((collection) => (
            <li
              key={collection.id}
              className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60"
            >
              <span className="min-w-0">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {collection.name}
                </span>{' '}
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t('smart.matches', { count: collection.matchCount })}
                </span>
              </span>
              <Button
                size="sm"
                variant="secondary"
                aria-label={`${t('smart.delete')} ${collection.name}`}
                onClick={() => remove(collection.id)}
              >
                {t('smart.delete')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function GroupsPanel({ onOpenImage, refreshToken = 0 }: GroupsPanelProps) {
  const { t } = useI18n();
  const groups = useGroups();
  // Stable actions only: `groups` itself is a fresh object each render, so
  // depending on it would re-run the member loader forever.
  const { loadImages, refresh } = groups;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [members, setMembers] = useState<GroupImage[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const askedForNames = useRef<number | null>(null);

  const selected = groups.groups.find((group) => group.id === selectedId) ?? null;

  // Importing images changes which groups exist; reload when the library does.
  useEffect(() => {
    if (refreshToken > 0) void refresh();
    // `refresh` is stable (useCallback with no deps).
  }, [refreshToken, refresh]);

  const loadMembers = useCallback(
    async (groupId: string) => {
      setMembersLoading(true);
      try {
        setMembers(await loadImages(groupId));
      } finally {
        setMembersLoading(false);
      }
    },
    [loadImages],
  );

  useEffect(() => {
    if (selectedId) void loadMembers(selectedId);
    else setMembers([]);
  }, [selectedId, loadMembers]);

  // Right after clustering, ask the user what to call the new folders — a
  // generated "Group 3" means nothing to them.
  useEffect(() => {
    const report = groups.report;
    if (!report || report.groupsCreated === 0 || dialog !== null) return;
    if (askedForNames.current === report.groupsCreated) return;
    const unnamed = groups.groups.find(needsName);
    if (!unnamed) return;
    askedForNames.current = report.groupsCreated;
    setDialog({ mode: 'rename', group: unnamed });
  }, [groups.report, groups.groups, dialog]);

  const memberLabel = (count: number): string =>
    count === 1 ? t('groups.members.one', { count }) : t('groups.members.other', { count });

  return (
    <section className="flex flex-col gap-4" aria-labelledby="groups-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="groups-heading"
            className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            <LayersIcon className="size-4" />
            {t('groups.title')}
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            {t('groups.desc')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              // Ask again for the names of any folder this rebuild creates.
              askedForNames.current = null;
              void groups.rebuild();
            }}
            disabled={groups.busy}
            title={t('groups.rebuildHint')}
          >
            {groups.busy ? t('groups.rebuilding') : t('groups.rebuild')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDialog({ mode: 'create' })}
            disabled={groups.busy}
          >
            {t('groups.new')}
          </Button>
        </div>
      </div>

      {groups.error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {groups.error}
        </div>
      ) : null}

      {groups.report ? (
        <p role="status" className="text-xs text-indigo-600 dark:text-indigo-400">
          {t('groups.report', {
            groups: groups.report.groupsCreated + groups.report.groupsKept,
            grouped: groups.report.imagesGrouped,
            skipped: groups.report.imagesSkipped,
          })}
        </p>
      ) : null}

      <SmartCollectionsSection />

      {selected ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
              ← {t('groups.back')}
            </Button>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {selected.name}
            </h3>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {memberLabel(members.length)}
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {selected.kind === 'visual' ? t('groups.kind.visual') : t('groups.kind.manual')}
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              {members.length > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="share-group-photos"
                  onClick={() =>
                    openShareChooser(
                      members.map((member) => member.image.filePath),
                      selected.name,
                    )
                  }
                >
                  <ShareIcon className="size-3.5" />
                  {t('share.title')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setDialog({ mode: 'rename', group: selected })}
              >
                {t('groups.rename')}
              </Button>
              <Button size="sm" variant="danger" onClick={() => setConfirmDelete(selected.id)}>
                {t('groups.delete')}
              </Button>
            </span>
          </div>

          {membersLoading ? (
            <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
              {t('groups.loading')}
            </p>
          ) : members.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('groups.emptyMembers')}</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {members.map((member) => (
                <GroupThumb
                  key={member.image.id}
                  image={member.image}
                  onOpen={onOpenImage}
                  badge={
                    member.similarity === null
                      ? undefined
                      : `${Math.round(member.similarity * 100)}%`
                  }
                  action={{
                    label: t('groups.removePhoto'),
                    onClick: () => {
                      void groups
                        .dropImage(selected.id, member.image.id)
                        .then(() => loadMembers(selected.id));
                    },
                  }}
                />
              ))}
            </div>
          )}
        </div>
      ) : groups.loading && groups.groups.length === 0 ? (
        <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
          {t('groups.loading')}
        </p>
      ) : groups.groups.length === 0 ? (
        <p className="max-w-2xl text-sm text-slate-500 dark:text-slate-400">{t('groups.empty')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {groups.groups.map((group) => (
            <article
              key={group.id}
              className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            >
              <button
                type="button"
                onClick={() => setSelectedId(group.id)}
                aria-label={`${t('groups.open')} ${group.name}`}
                className="block aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800"
              >
                {group.coverImageId ? (
                  <GroupCoverImage imageId={group.coverImageId} label={group.name} />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                    {t('groups.noCover')}
                  </span>
                )}
              </button>
              <div className="flex flex-col gap-1 p-2.5">
                <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                  {group.name}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {memberLabel(group.memberCount)} ·{' '}
                  {group.kind === 'visual' ? t('groups.kind.visual') : t('groups.kind.manual')}
                </span>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(group.id)}>
                    {t('groups.open')}
                  </Button>
                  <Button
                    size="sm"
                    variant={needsName(group) ? 'primary' : 'ghost'}
                    onClick={() => setDialog({ mode: 'rename', group })}
                  >
                    {needsName(group) ? t('groups.nameThis') : t('groups.rename')}
                  </Button>
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      <GroupNameDialog
        open={dialog !== null}
        title={dialog?.mode === 'rename' ? t('groups.renameTitle') : t('groups.nameTitle')}
        description={t('groups.nameDesc')}
        placeholder={t('groups.namePlaceholder')}
        initialValue={dialog?.mode === 'rename' ? dialog.group.name : ''}
        confirmLabel={dialog?.mode === 'rename' ? t('groups.rename') : t('groups.nameSave')}
        cancelLabel={t('common.cancel')}
        emptyLabel={t('groups.nameEmpty')}
        onCancel={() => setDialog(null)}
        onSubmit={(name) => {
          const state = dialog;
          setDialog(null);
          if (!state) return;
          if (state.mode === 'create') {
            void groups.create(name).then((group) => {
              if (group) setSelectedId(group.id);
            });
          } else {
            void groups.rename(state.group.id, name);
          }
        }}
      />

      {confirmDelete ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <p>{t('groups.deleteConfirm')}</p>
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                const id = confirmDelete;
                setConfirmDelete(null);
                setSelectedId(null);
                void groups.remove(id);
              }}
            >
              {t('groups.delete')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Cover thumbnail fetched lazily by image id. */
function GroupCoverImage({ imageId, label }: { imageId: string; label: string }) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadThumbnail(imageId).then((url) => {
      if (!cancelled) setThumbnail(url);
    });
    return () => {
      cancelled = true;
    };
  }, [imageId]);

  if (!thumbnail) {
    return (
      <span className="flex h-full w-full items-center justify-center text-xs text-slate-400">
        …
      </span>
    );
  }
  return (
    <img
      src={thumbnail}
      alt={`Cover of ${label}`}
      loading="lazy"
      className="h-full w-full object-cover"
    />
  );
}
