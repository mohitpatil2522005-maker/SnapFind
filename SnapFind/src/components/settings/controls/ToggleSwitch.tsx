//! Accessible toggle with a visible On/Off status word (colour-independent
//! state, docs/settings-windows-plan.md §6.5). Fixed 44x24px pill track with
//! 18px inner thumb and 3px inner padding — zero overflow outside card borders.

import { useId } from 'react';
import { cn } from '@/lib/utils/cn';

export function ToggleSwitch({
  checked,
  onCheckedChange,
  onChange,
  label,
  accessibleName,
  statusLabel,
  disabled,
  className,
}: {
  checked: boolean;
  /** Called with the next state when the switch is activated. */
  onCheckedChange?: (checked: boolean) => void;
  onChange?: (checked: boolean) => void;
  /** Accessible name of the switch (row title). */
  label: string;
  accessibleName?: string;
  /** Visible state word under the switch (On/Off from the catalog). */
  statusLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const handleChange = onCheckedChange ?? onChange ?? (() => {});
  const displayStatus = statusLabel ?? (checked ? 'On' : 'Off');
  const a11yName = accessibleName ?? label;

  return (
    <span className={cn('inline-flex w-11 shrink-0 flex-col items-center gap-1', className)}>
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-label={a11yName}
        disabled={disabled}
        onClick={() => handleChange(!checked)}
        className={cn(
          // The button carries a 44px touch target on mobile; the visible
          // 44x24 pill is the inner track span, so the design size is unchanged.
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-focus',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <span
          className={cn(
            'relative inline-flex h-6 w-11 shrink-0 items-center overflow-hidden rounded-full border border-sf-line p-[3px] transition-colors',
            checked ? 'border-transparent bg-sf-accent' : 'bg-sf-elevated',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none inline-block size-[18px] transform rounded-full shadow-xs transition-transform',
              checked
                ? 'translate-x-5 bg-sf-on-accent rtl:-translate-x-5'
                : 'translate-x-0 bg-sf-text/80',
            )}
          />
        </span>
      </button>
      <span
        aria-hidden="true"
        className={cn(
          'text-[11px] font-medium',
          disabled ? 'text-sf-disabled-text' : 'text-sf-muted',
        )}
      >
        {displayStatus}
      </span>
    </span>
  );
}
