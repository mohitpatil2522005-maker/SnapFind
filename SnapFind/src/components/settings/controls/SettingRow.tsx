//! Shared row anatomy for every settings surface (hub rows and section-window
//! rows). Logical CSS (`text-start`) so RTL mirrors without overrides
//! (docs/settings-windows-plan.md §4).
//!
//! Hub rows are `<button>`s (keyboard reachable). Rows with a live control
//! (`trailing`/`children`) render a `<div>` — never nest a switch inside a
//! button. `trailing` and `children` are equivalent; `children` allows the
//! JSX-nesting style.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export function SettingRow({
  icon,
  focusId,
  testId,
  title,
  description,
  footer,
  extra,
  trailing,
  children,
  badge,
  as,
  className,
  onClick,
}: {
  icon?: ReactNode;
  /** Deep-link target (`data-focus-id`); must be set for clickable rows. */
  focusId?: string;
  /** Alias of `focusId` for the `as="div"` call style. */
  testId?: string;
  title: ReactNode;
  description?: ReactNode;
  /** Extra content under the description (status lines, progress, links). */
  footer?: ReactNode;
  extra?: ReactNode;
  /** Trailing control. Its presence turns the row into a static `<div>`. */
  trailing?: ReactNode;
  /** Alternative to `trailing`, passed as JSX children. */
  children?: ReactNode;
  /**
   * Small status pill (e.g. "On this PC" / "Cloud") shown before the chevron.
   * It lives in the row flow so it can never overlap the chevron or run under
   * the description text — the previous absolute positioning did both.
   */
  badge?: ReactNode;
  /** Force the element kind; default is inferred from `onClick`/`trailing`. */
  as?: 'button' | 'div';
  className?: string;
  /** Only used on navigable rows (no trailing control). */
  onClick?: () => void;
}) {
  const extraContent = footer ?? extra;
  const control = trailing ?? children;
  const interactive =
    as === 'button' || (as === undefined && onClick !== undefined && control === undefined);
  const Tag = (interactive ? 'button' : 'div') as 'button';
  const id = focusId ?? testId;
  return (
    <Tag
      {...(interactive ? { type: 'button' as const, onClick } : {})}
      data-focus-id={id}
      data-testid={id}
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
          <span className="mt-0.5 block text-xs leading-relaxed text-sf-muted">{description}</span>
        )}
        {extraContent !== undefined && <span className="mt-2 block">{extraContent}</span>}
      </span>
      {badge !== undefined && <span className="shrink-0">{badge}</span>}
      {/* The trailing control wraps instead of being clipped: `overflow-hidden`
          used to cut the AI-ranking index buttons off at the window edge, and
          the toggle's On/Off word with it. */}
      {control !== undefined && (
        <span className="flex min-w-0 shrink flex-wrap items-center justify-end gap-2">
          {control}
        </span>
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
