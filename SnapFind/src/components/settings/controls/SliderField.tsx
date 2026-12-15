//! Reusable slider row (design spec §3): a range input with a live value
//! readout and an optional inline action button.
//!
//! The track uses the semantic accent token (`accent-sf-accent`) instead of a
//! hardcoded palette color, so light and dark themes stay in sync. The input
//! is 44px tall on mobile (touch target) and compact on desktop.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  formatValue,
  action,
  disabled,
  testId,
  className,
}: {
  /** Accessible name of the range input. */
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** Renders the readout text; defaults to the raw value. */
  formatValue?: (value: number) => string;
  /** Optional inline action (e.g. the "Re-group" button). */
  action?: ReactNode;
  disabled?: boolean;
  testId?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-3', className)}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        data-testid={testId}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn(
          'h-11 w-full min-w-40 flex-1 accent-sf-accent sm:h-8',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      />
      <span className="min-w-10 text-center font-mono text-xs tabular-nums text-sf-muted">
        {formatValue ? formatValue(value) : value}
      </span>
      {action}
    </div>
  );
}
