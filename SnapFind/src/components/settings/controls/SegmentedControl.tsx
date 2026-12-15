//! Reusable segmented control (design spec §3): a compact pill switcher for
//! 2–3 mutually exclusive options (System | Light | Dark, search modes).
//!
//! Rendered as a group of `aria-pressed` buttons instead of a radio group so
//! it needs no roving tabindex and stays keyboard-native on desktop, tablet
//! and mobile. Each segment keeps a >= 44px touch target on small screens.

import { cn } from '@/lib/utils/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled,
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Accessible name of the group (usually the row title). */
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('flex max-w-full items-center gap-1 rounded-xl bg-sf-field p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-11 rounded-lg px-3 text-xs font-medium transition-colors sm:min-h-8',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus',
              active
                ? 'bg-sf-accent text-sf-on-accent'
                : 'text-sf-muted hover:bg-sf-card-hover hover:text-sf-text',
              disabled && 'cursor-not-allowed opacity-50',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
