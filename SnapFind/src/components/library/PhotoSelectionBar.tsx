//! Contextual Bulk Action Bar aligned with Section 2 [16].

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
      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-sf-accent/45 bg-sf-elevated/95 px-3.5 py-2.5 text-sm text-sf-text shadow-md backdrop-blur-sm"
    >
      <span className="font-semibold text-sf-text">{t('library.selection.count', { count })}</span>
      <span className="hidden text-xs text-sf-muted sm:inline">{t('library.selection.hint')}</span>
      <div className="ml-auto flex flex-wrap gap-2">
        {count < available ? (
          <Button size="sm" variant="secondary" onClick={onSelectAll}>
            {t('library.selection.selectAll')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onClear}>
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
