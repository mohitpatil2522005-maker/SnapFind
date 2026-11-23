import { useEffect, useState } from 'react';
import { listDrives } from '@/tauri/commands';
import type { DriveInfo } from '@/lib/db/types';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import {
  DriveIcon,
  RefreshIcon,
  FolderIcon,
  CheckIcon,
  AlertTriangleIcon,
} from '@/components/ui/icons';

export interface PendriveBrowserProps {
  /** Called when a pendrive is selected for import. */
  onImportFromDrive?: (drivePath: string) => void;
  /** Called when a pendrive is selected as copy destination. */
  onSelectAsDestination?: (drivePath: string) => void;
  /** Called when the user wants to browse the drive's photos in the app. */
  onOpenDrive?: (drivePath: string) => void;
  /** Show only removable drives (pendrives, SD cards). */
  showOnlyRemovable?: boolean;
  /** Hide the import/copy action buttons (read-only view). */
  readOnly?: boolean;
}

export function PendriveBrowser({
  onImportFromDrive,
  onOpenDrive,
  onSelectAsDestination,
  showOnlyRemovable = false,
  readOnly = false,
}: PendriveBrowserProps) {
  const { t } = useI18n();
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDrive, setSelectedDrive] = useState<string | null>(null);

  const loadDrives = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listDrives();
      setDrives(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load drives');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDrives();
  }, []);

  const filteredDrives = showOnlyRemovable ? drives.filter((d) => d.isRemovable) : drives;

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const getUsagePercent = (total: number, available: number): number => {
    if (total === 0) return 0;
    return Math.round(((total - available) / total) * 100);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <RefreshIcon className="size-6 animate-spin text-indigo-600" />
        <span className="ml-2 text-sm text-slate-600 dark:text-slate-400">
          {t('pendrive.loading')}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/40">
        <div className="flex items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
          <AlertTriangleIcon className="size-4 flex-shrink-0" />
          <span>{t('pendrive.error', { message: error })}</span>
          <Button size="sm" variant="ghost" onClick={loadDrives} className="ml-auto">
            {t('pendrive.retry')}
          </Button>
        </div>
      </div>
    );
  }

  if (filteredDrives.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
        <DriveIcon className="size-12 mx-auto text-slate-300 dark:text-slate-600" />
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          {showOnlyRemovable ? t('pendrive.noRemovable') : t('pendrive.noDrives')}
        </p>
        <Button size="sm" variant="secondary" onClick={loadDrives} className="mt-3">
          <RefreshIcon className="size-4 mr-1" />
          {t('pendrive.refresh')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {showOnlyRemovable ? t('pendrive.removableDrives') : t('pendrive.allDrives')}
        </h3>
        <Button size="sm" variant="ghost" onClick={loadDrives} aria-label={t('pendrive.refresh')}>
          <RefreshIcon className="size-4" />
        </Button>
      </div>

      <div className="space-y-2" role="list">
        {filteredDrives.map((drive) => (
          <div
            key={drive.path}
            role="listitem"
            className={cn(
              'relative flex items-center gap-3 rounded-xl border p-3 transition-colors',
              'dark:border-slate-700 dark:bg-slate-900/50',
              selectedDrive === drive.path
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30'
                : 'border-slate-200 hover:border-indigo-300 dark:hover:border-indigo-700',
            )}
            onClick={() => setSelectedDrive((prev) => (prev === drive.path ? null : drive.path))}
          >
            <div
              className={cn(
                'flex h-12 w-12 shrink-0 items-center justify-center rounded-lg',
                drive.isRemovable
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
              )}
            >
              <DriveIcon className="size-6" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {drive.name || drive.path}
                </p>
                {drive.isRemovable && (
                  <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                    <span className="relative flex h-1.5 w-1.5 rounded-full bg-amber-500" />
                    {t('pendrive.removable')}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {drive.path} {drive.fileSystem ? `· ${drive.fileSystem}` : ''}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 max-w-[120px] h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      getUsagePercent(drive.totalSpace, drive.availableSpace) > 90
                        ? 'bg-rose-500'
                        : 'bg-indigo-500',
                    )}
                    style={{
                      width: `${getUsagePercent(drive.totalSpace, drive.availableSpace)}%`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatBytes(drive.availableSpace)}{' '}
                  {t('pendrive.freeOf', {
                    total: formatBytes(drive.totalSpace),
                  })}
                </span>
              </div>
            </div>

            {!readOnly && (onImportFromDrive || onSelectAsDestination || onOpenDrive) && (
              <div className="flex flex-col items-end gap-1">
                {onOpenDrive && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDrive(drive.path);
                    }}
                    title={t('pendrive.open')}
                  >
                    {t('pendrive.open')}
                  </Button>
                )}
                {onImportFromDrive && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      onImportFromDrive(drive.path);
                    }}
                    disabled={!drive.isRemovable && showOnlyRemovable}
                    title={t('pendrive.importFrom')}
                  >
                    <FolderIcon className="size-3.5 mr-1" />
                    {t('pendrive.import')}
                  </Button>
                )}
                {onSelectAsDestination && (
                  <Button
                    size="sm"
                    variant={selectedDrive === drive.path ? 'primary' : 'secondary'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAsDestination(drive.path);
                    }}
                    title={t('pendrive.selectAsDestination')}
                  >
                    {selectedDrive === drive.path ? (
                      <>
                        <CheckIcon className="size-3.5 mr-1" />
                        {t('pendrive.selected')}
                      </>
                    ) : (
                      t('pendrive.useForCopy')
                    )}
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
