//! Switch — accessible on/off control (light library theme).
//!
//! Uses a real `<input type="checkbox" role="switch">` so keyboard, screen
//! readers and `label` clicks all work, and paints the track + thumb from
//! `peer-checked:` variants (the previous version moved the *track* and had no
//! thumb at all, which looked like a plain grey pill in both states).
//! Settings windows use `settings/controls/ToggleSwitch` (dark sf-* theme and a
//! visible On/Off word).

import * as React from 'react';

import { cn } from '@/lib/utils/cn';

export interface SwitchProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type' | 'onChange' | 'size'
> {
  /** Visible text next to the track (optional). */
  label?: string;
  onChange?: (checked: boolean) => void;
  /** Alias of `onChange`, matching `ToggleSwitch`'s naming. */
  onCheckedChange?: (checked: boolean) => void;
  /** Hide the text but keep it as the accessible name. */
  hideLabel?: boolean;
}

export const Switch = React.forwardRef<HTMLInputElement, SwitchProps>(function Switch(
  { className, label, checked, onChange, onCheckedChange, hideLabel, disabled, ...props },
  ref,
) {
  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onChange?.(event.target.checked);
    onCheckedChange?.(event.target.checked);
  };

  return (
    <label
      className={cn(
        'inline-flex select-none items-center gap-2 text-xs',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
        className,
      )}
    >
      <span className="relative inline-flex h-5 w-9 shrink-0 items-center">
        <input
          ref={ref}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={handleChange}
          aria-label={props['aria-label'] ?? label}
          className="peer sr-only"
          {...props}
        />
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-0 rounded-full bg-slate-300 transition-colors dark:bg-slate-700',
            'peer-checked:bg-indigo-600',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute start-0.5 size-4 rounded-full bg-white shadow transition-transform',
            'peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4',
          )}
        />
      </span>
      {label && !hideLabel ? <span>{label}</span> : null}
    </label>
  );
});
Switch.displayName = 'Switch';
