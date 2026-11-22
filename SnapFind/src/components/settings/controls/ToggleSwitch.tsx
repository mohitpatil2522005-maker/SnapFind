//! Toggle matching the settings design: accent pill with the knob at the
//! inline-end when on, neutral pill with the knob at the inline-start when off,
//! plus the explicit word ("On"/"Off") so state never depends on colour.
//! Knob position uses logical properties, so RTL mirrors automatically.

import { cn } from '@/lib/utils/cn';

export interface ToggleSwitchProps {
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  /** Accessible name of the setting being toggled. */
  label: string;
  /** Visible state word, already localized. */
  statusLabel: string;
  disabled?: boolean;
}

export function ToggleSwitch({
  checked,
  onCheckedChange,
  label,
  statusLabel,
  disabled,
}: ToggleSwitchProps) {
  return (
    <span className="flex items-center gap-2.5">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-full transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
          'disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-sf-accent' : 'bg-sf-line',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full transition-[inset-inline-start]',
            checked
              ? 'start-[calc(100%-1.375rem)] bg-sf-on-accent'
              : 'start-0.5 bg-sf-text',
          )}
        />
      </button>
      <span className="w-9 text-start text-sm text-sf-text">{statusLabel}</span>
    </span>
  );
}