//! Card row primitive shared by the settings hub and every section window.
//! Clickable rows (hub options) render as one big button with a chevron;
//! rows that embed controls render as a plain container so inputs stay usable.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { ChevronRightIcon } from '@/components/ui/icons';

export interface SettingRowProps {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Status line / links / progress under the description. */
  footer?: ReactNode;
  /** Trailing controls or a live value summary. */
  trailing?: ReactNode;
  /** Makes the whole row clickable (opens a settings window) + chevron. */
  onOpen?: () => void;
  /** Target for hub deep-links (`?focus=` → scroll + flash). */
  focusId?: string;
  className?: string;
}

const CARD = 'flex w-full items-start gap-4 rounded-[14px] bg-sf-card px-6 py-5 text-start';
const TITLE = 'block text-[17px] font-medium leading-snug text-sf-text';
const DESCRIPTION = 'mt-1 block max-w-[72ch] text-sm leading-relaxed text-sf-muted';
const FOOTER = 'mt-3 block space-y-2 text-sm';
const TRAILING = 'flex shrink-0 items-center gap-3 ps-4';

export function SettingRow({
  icon,
  title,
  description,
  footer,
  trailing,
  onOpen,
  focusId,
  className,
}: SettingRowProps) {
  const content = (
    <>
      <span className="mt-0.5 shrink-0 text-sf-text">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={TITLE}>{title}</span>
        {description ? <span className={DESCRIPTION}>{description}</span> : null}
        {footer ? <span className={FOOTER}>{footer}</span> : null}
      </span>
      {trailing ? <span className={TRAILING}>{trailing}</span> : null}
      {onOpen ? (
        <ChevronRightIcon
          className="size-5 shrink-0 self-center text-sf-muted rtl:-scale-x-100"
          data-testid="row-chevron"
        />
      ) : null}
    </>
  );

  const classes = cn(
    CARD,
    onOpen
      ? 'cursor-pointer transition-colors hover:bg-sf-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent'
      : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
    className,
  );

  if (onOpen) {
    return (
      <button
        type="button"
        data-focus-id={focusId}
        onClick={onOpen}
        className={classes}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-focus-id={focusId} tabIndex={-1} className={classes}>
      {content}
    </div>
  );
}