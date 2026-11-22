//! Shared row anatomy for every settings surface (hub rows and section-window
//! rows). Logical CSS (`text-start`) so RTL mirrors without overrides
//! (docs/settings-windows-plan.md §4).
//!
//! Hub rows are `<button>`s (keyboard reachable). Rows with a live control
//! (`trailing`) render a `<div>` — never nest a switch inside a button.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export function SettingRow({
  icon,
  focusId,
  title,
  description,
  footer,
  trailing,
  className,
  onClick,
}: {
  icon?: ReactNode;
  /** Deep-link target (`data-focus-id`); must be set for clickable rows. */
  focusId?: string;
  title: ReactNode;
  description?: ReactNode;
  /** Extra content under the description (status lines, progress, links). */
  footer?: ReactNode;
  /** Trailing control. Its presence turns the row into a static `<div>`. */
  trailing?: ReactNode;
  className?: string;
  /** Only used when there is no `trailing` control (hub rows). */
  onClick?: () => void;
}) {
  const interactive = onClick !== undefined && trailing === undefined;
  const Tag = (interactive ? 'button' : 'div') as 'button';
  return (
    <Tag
      {...(interactive ? { type: 'button' as const, onClick } : {})}
      data-focus-id={focusId}
      data-testid={focusId}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl bg-sf-card px-4 py-3.5 text-start',
        interactive && 'cursor-pointer hover:bg-sf-card-hover',
        className,
      )}
    >
      {icon !== undefined && (
        <span aria-hidden="true" className="shrink-0 text-sf-muted">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-sf-text">{title}</span>
        {description !== undefined && (
          <span className="mt-0.5 block text-xs leading-relaxed text-sf-muted">
            {description}
          </span>
        )}
        {footer !== undefined && <span className="mt-2 block">{footer}</span>}
      </span>
      {trailing !== undefined && (
        <span className="flex shrink-0 items-center gap-2">{trailing}</span>
      )}
      {interactive && (
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          className="h-4 w-4 shrink-0 text-sf-disabled-text rtl:-scale-x-100"
        >
          <path
            d="M7.5 4.5 13 10l-5.5 5.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </Tag>
  );
}
