//! Watched folder row: path + indexed count, `in:name` name field, Subfolders
//! checkbox, reveal-in-file-manager and a two-step destructive remove (removing
//! takes the folder's images out of the index).

import { useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { FolderIcon, FolderOpenIcon, TrashIcon } from '@/components/ui/icons';
import { SettingRow } from './SettingRow';
import { SettingsButton } from './SettingsButton';

export interface FolderRowProps {
  path: string;
  count: number;
  name: string;
  includeSubfolders: boolean;
  onNameChange(name: string): void;
  onSubfoldersChange(checked: boolean): void;
  onOpen(): void;
  onRemove(): void;
  focusId?: string;
}

export function FolderRow({
  path,
  count,
  name,
  includeSubfolders,
  onNameChange,
  onSubfoldersChange,
  onOpen,
  onRemove,
  focusId,
}: FolderRowProps) {
  const { t, fmt } = useI18n();
  const [armed, setArmed] = useState(false);

  return (
    <SettingRow
      icon={<FolderIcon />}
      focusId={focusId}
      title={
        <bdi dir="ltr" className="break-all text-[15px]">
          {path}
        </bdi>
      }
      description={t('folders.images', { count: fmt.number(count) })}
      trailing={
        <>
          <input
            type="text"
            value={name}
            aria-label={`${t('folders.nameLabel')}: ${path}`}
            title={t('folders.nameHint')}
            onChange={(event) => onNameChange(event.target.value)}
            className={cn(
              'w-52 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-[15px] text-sf-text',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent',
            )}
          />
          <label className="flex cursor-pointer items-center gap-2 text-[15px] text-sf-text">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(event) => onSubfoldersChange(event.target.checked)}
              className="size-5 rounded accent-sf-accent"
            />
            {t('folders.subfolders')}
          </label>
          <button
            type="button"
            aria-label={`${t('folders.open')}: ${path}`}
            onClick={onOpen}
            className="rounded-lg p-2 text-sf-muted hover:bg-sf-button hover:text-sf-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
          >
            <FolderOpenIcon className="size-5" />
          </button>
          {armed ? (
            <>
              <SettingsButton
                variant="danger"
                onClick={() => {
                  setArmed(false);
                  onRemove();
                }}
              >
                {t('common.confirm')}
              </SettingsButton>
              <SettingsButton variant="ghost" onClick={() => setArmed(false)}>
                {t('common.cancel')}
              </SettingsButton>
            </>
          ) : (
            <button
              type="button"
              aria-label={`${t('folders.remove')}: ${path}`}
              onClick={() => setArmed(true)}
              className="rounded-lg p-2 text-sf-muted hover:bg-sf-button hover:text-sf-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
            >
              <TrashIcon className="size-5" />
            </button>
          )}
        </>
      }
    />
  );
}