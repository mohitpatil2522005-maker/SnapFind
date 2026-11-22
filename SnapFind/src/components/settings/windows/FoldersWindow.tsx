//! Folders window: watched/indexed roots. Each row shows the path and its
//! indexed image count, the `in:name` search name, a Subfolders checkbox, a
//! reveal-in-file-manager button and a two-step destructive remove. The footer
//! bar carries the totals and the Add folder button (native folder picker).

import { useCallback, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { importFolder, removeWatchedFolder } from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { PlusIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import {
  SettingsWindowShell,
  type SectionWindowProps,
} from '../SettingsWindowShell';
import { FolderRow } from '../controls/FolderRow';
import { SettingsButton } from '../controls/SettingsButton';
import { useSettingsData } from '../useSettingsData';

interface FolderOption {
  name: string;
  includeSubfolders: boolean;
}

type FolderOptions = Record<string, FolderOption>;

function readOptions(raw: string): FolderOptions {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as FolderOptions) : {};
  } catch {
    return {};
  }
}

/** Default search name: lowercased folder basename, de-duplicated. */
function defaultName(path: string, taken: ReadonlySet<string>): string {
  const base = (path.split(/[\\/]/).filter(Boolean).pop() ?? 'folder').toLowerCase();
  let name = base;
  let suffix = 1;
  while (taken.has(name)) {
    name = `${base}-${suffix}`;
    suffix += 1;
  }
  return name;
}

export function FoldersWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const stored = useSelector(() => settingsStore.folder_options.get());
  const { folders, folderCount, indexedImages, refresh } = useSettingsData();
  const [error, setError] = useState<string | null>(null);

  const options = readOptions(stored);

  const saveOptions = useCallback(
    (next: FolderOptions) => {
      void updateSetting('folder_options', JSON.stringify(next));
    },
    [],
  );

  const optionFor = (path: string, taken: ReadonlySet<string>): FolderOption =>
    options[path] ?? {
      name: defaultName(path, taken),
      includeSubfolders: true,
    };

  const onAddFolder = async (): Promise<void> => {
    setError(null);
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: t('folders.add'),
      });
      if (typeof selected === 'string' && selected.length > 0) {
        await importFolder(selected);
        refresh();
      }
    } catch (cause) {
      setError(
        t('common.error', {
          message: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }
  };

  const summary = t('folders.summary', {
    folders: t('folders.count', { count: folderCount }),
    images: t('folders.imagesIndexed', { count: indexedImages }),
  });

  const taken = new Set(
    folders.map((folder) =>
      (options[folder.folder]?.name ?? '').trim().toLowerCase(),
    ),
  );

  return (
    <SettingsWindowShell
      title={t('section.folders')}
      onBack={() => void openSettingsWindow('hub', { title: t('app.title') })}
    >
      <p className="mt-4 max-w-[80ch] text-[15px] leading-relaxed text-sf-muted">
        {t('folders.intro')}
      </p>

      {error ? (
        <p role="alert" className="mt-4 text-sm text-sf-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-6 space-y-3">
        {folders.length === 0 ? (
          <div className="rounded-[14px] bg-sf-card px-6 py-5 text-sm text-sf-muted">
            {t('folders.empty')}
          </div>
        ) : (
          folders.map((folder) => {
            const option = optionFor(folder.folder, taken);
            return (
              <FolderRow
                key={folder.folder}
                focusId={
                  folder.folder === folders[0]?.folder
                    ? FOCUS.foldersList
                    : undefined
                }
                path={folder.folder}
                count={folder.count}
                name={option.name}
                includeSubfolders={option.includeSubfolders}
                onNameChange={(name) =>
                  saveOptions({
                    ...options,
                    [folder.folder]: { ...option, name },
                  })
                }
                onSubfoldersChange={(includeSubfolders) =>
                  saveOptions({
                    ...options,
                    [folder.folder]: { ...option, includeSubfolders },
                  })
                }
                onOpen={() => {
                  void revealItemInDir(folder.folder).catch((cause: unknown) =>
                    setError(
                      t('common.error', {
                        message:
                          cause instanceof Error
                            ? cause.message
                            : String(cause),
                      }),
                    ),
                  );
                }}
                onRemove={() => {
                  setError(null);
                  void removeWatchedFolder(folder.folder)
                    .then(refresh)
                    .catch((cause: unknown) =>
                      setError(
                        t('common.error', {
                          message:
                            cause instanceof Error
                              ? cause.message
                              : String(cause),
                        }),
                      ),
                    );
                }}
              />
            );
          })
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-[14px] bg-sf-card px-6 py-4">
        <span className="text-[15px] text-sf-muted">{summary}</span>
        <SettingsButton
          variant="accent"
          icon={<PlusIcon className="size-4" />}
          onClick={() => void onAddFolder()}
        >
          {t('folders.add')}
        </SettingsButton>
      </div>
    </SettingsWindowShell>
  );
}