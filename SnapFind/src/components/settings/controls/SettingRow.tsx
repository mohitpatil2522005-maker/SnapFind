//! Shared row anatomy for every settings surface (hub rows and section-window
//! controls). Logical CSS only (`text-start`) so RTL mirrors for free
//! (docs/settings-windows-plan.md §4).
//!
//! Hub rows are `<button>`s (keyboard reachable, open a section window). Rows
//! hosting live controls (section windows) render a `<div>` — a switch or
//! stepper must never be nested inside a button.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export function SettingRow({
  icon,
  title,
  description,
  children,
  extra,
  as = 'button',
  testId,
  className,
  onClick,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  /** Trailing control (switch, stepper, select, value text, or nothing). */
  children?: ReactNode;
  /** Content under the description (status lines, progress bars, links). */
  extra?: ReactNode;
  /** `button` = navigable hub row; `div` = static section-window row. */
  as?: 'button' | 'div';
  /** Also used as `data-focus-id` for hub deep links. */
  testId?: string;
  className?: string;
  onClick?: () => void;
}) {
  const interactive = as === 'button';
  const Tag = (interactive ? 'button' : 'div') as 'button';
  return (
    <Tag
      {...(interactive ? { type: 'button' as const, onClick } : {})}
      data-testid={testId}
      data-focus-id={testId}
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
        {extra !== undefined && <span className="mt-2 block">{extra}</span>}
      </span>
      {children !== undefined && (
        <span className="flex shrink-0 items-center gap-2">{children}</span>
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
