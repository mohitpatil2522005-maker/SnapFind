import { useI18n } from '@/lib/i18n';
import { setPendingSharePaths, setShareMode } from '@/state/share';
import { closeShareChooser, type ShareChooserDestination } from '@/state/share-chooser';
import { CloudIcon, DriveIcon, FolderOpenIcon, QrIcon } from '@/components/ui/icons';

export type ShareChooserMode = ShareChooserDestination;

export interface ShareChooserDialogProps {
  open: boolean;
  paths: string[];
  title?: string;
  onClose?: () => void;
  onSelectMode: (mode: ShareChooserMode, paths: string[], title: string) => void;
}

export function ShareChooserDialog({
  open,
  paths,
  title = '',
  onClose,
  onSelectMode,
}: ShareChooserDialogProps) {
  const { t } = useI18n();
  if (!open) return null;

  const choose = (mode: ShareChooserMode) => {
    if (paths.length > 0) {
      setPendingSharePaths(paths, title);
    }
    if (mode !== 'qr') {
      setShareMode(mode);
    }
    if (onClose) onClose();
    else closeShareChooser();
    onSelectMode(mode, paths, title);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={() => (onClose ? onClose() : closeShareChooser())}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('share.chooserTitle', { count: paths.length })}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg space-y-4 rounded-t-3xl border border-sf-line bg-sf-card p-5 text-sf-text shadow-xl sm:rounded-3xl"
      >
        <div className="mx-auto h-1 w-9 rounded-full bg-sf-muted/40 sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">
              {t('share.chooserTitle', { count: paths.length })}
            </h2>
            <p className="mt-0.5 text-sm text-sf-muted">{t('share.chooserSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => (onClose ? onClose() : closeShareChooser())}
            aria-label={t('common.close')}
            className="flex size-10 shrink-0 items-center justify-center rounded-lg text-sf-muted hover:bg-sf-card-hover hover:text-sf-text"
          >
            ✕
          </button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => choose('cloud')}
            className="flex flex-col gap-1.5 rounded-2xl border border-sf-line bg-sf-field p-4 text-start transition-colors hover:border-sf-accent hover:bg-sf-card-hover"
          >
            <CloudIcon className="size-5 text-sf-accent" />
            <span className="text-sm font-semibold text-sf-text">{t('share.modeCloud')}</span>
            <span className="text-xs leading-relaxed text-sf-muted">
              {t('share.chooserCloudDesc')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => choose('lan')}
            className="flex flex-col gap-1.5 rounded-2xl border border-sf-line bg-sf-field p-4 text-start transition-colors hover:border-sf-accent hover:bg-sf-card-hover"
          >
            <DriveIcon className="size-5 text-sf-positive" />
            <span className="text-sm font-semibold text-sf-text">{t('share.modeLan')}</span>
            <span className="text-xs leading-relaxed text-sf-muted">
              {t('share.chooserLanDesc')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => choose('offline')}
            className="flex flex-col gap-1.5 rounded-2xl border border-sf-line bg-sf-field p-4 text-start transition-colors hover:border-sf-accent hover:bg-sf-card-hover"
          >
            <FolderOpenIcon className="size-5 text-sf-accent" />
            <span className="text-sm font-semibold text-sf-text">{t('share.modeOffline')}</span>
            <span className="text-xs leading-relaxed text-sf-muted">
              {t('share.chooserOfflineDesc')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => choose('qr')}
            className="flex flex-col gap-1.5 rounded-2xl border border-sf-line bg-sf-field p-4 text-start transition-colors hover:border-sf-accent hover:bg-sf-card-hover"
          >
            <QrIcon className="size-5 text-sf-accent" />
            <span className="text-sm font-semibold text-sf-text">{t('qr.title')}</span>
            <span className="text-xs leading-relaxed text-sf-muted">
              {t('share.chooserQrDesc')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
