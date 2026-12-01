//! Sticky bar above the gallery that appears while photos are selected:
//! selection count, "Select all", "Clear" and the "Copy photos" action.

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { CopyIcon, ShareIcon } from '@/components/ui/icons';

export interface PhotoSelectionBarProps {
  count: number;
  /** Total photos currently loaded in the gallery. */
  available: number;
  onCopy: () => void;
  onShare: () => void;
  onSelectAll: () => void;
  onClear: () => void;
}

export function PhotoSelectionBar({
  count,
  available,
  onCopy,
  onShare,
  onSelectAll,
  onClear,
}: PhotoSelectionBarProps) {
  const { t } = useI18n();
  if (count === 0) return null;

  return (
    <div
      data-testid="selection-bar"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/95 px-3 py-2 text-sm text-indigo-900 shadow-sm backdrop-blur dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-100"
    >
      <span className="font-medium">{t('library.selection.count', { count })}</span>
      <span className="hidden text-xs text-indigo-700/70 sm:inline dark:text-indigo-300/70">
        {t('library.selection.hint')}
      </span>
      <div className="ml-auto flex flex-wrap gap-2">
        {count < available ? (
          <Button size="sm" variant="secondary" onClick={onSelectAll}>
            {t('library.selection.selectAll')}
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={onClear}>
          {t('library.selection.clear')}
        </Button>
        <Button size="sm" data-testid="selection-copy" onClick={onCopy}>
          <CopyIcon className="size-4" />
          {t('copy.title')}
        </Button>
        <Button size="sm" data-testid="selection-share" onClick={onShare}>
          <ShareIcon className="size-4" />
          {t('share.title')}
        </Button>
      </div>
    </div>
  );
}
