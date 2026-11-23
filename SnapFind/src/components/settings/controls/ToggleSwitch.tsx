//! Accessible toggle with a visible On/Off status word (colour-independent
//! state, docs/settings-windows-plan.md §6.5). Dark sf-* theme; `aria-checked`
//! comes from the `role="switch"` button. Logical layout — RTL mirrors free.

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
    <span className={cn('inline-flex flex-col items-center gap-1 w-11 shrink-0', className)}>
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-label={a11yName}
        disabled={disabled}
        onClick={() => handleChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
          checked ? 'bg-sf-accent' : 'bg-sf-field',
          disabled && 'cursor-not-allowed bg-sf-disabled opacity-70',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none inline-block h-4 w-4 transform rounded-full transition-transform',
            checked
              ? 'translate-x-5 bg-sf-on-accent rtl:-translate-x-5'
              : 'translate-x-1 bg-sf-disabled-text rtl:-translate-x-1',
          )}
        />
      </button>
      <span
        aria-hidden="true"
        className={cn('text-xs font-medium', disabled ? 'text-sf-disabled-text' : 'text-sf-muted')}
      >
        {displayStatus}
      </span>
    </span>
  );
}
