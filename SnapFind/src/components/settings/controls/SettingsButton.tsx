//! Buttons for the settings windows. Separate from `@/components/ui/button`
//! because the settings surface is always dark with a cyan accent (see
//! docs/settings-windows-plan.md §4) — same API shape, settings palette.

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

type Variant = 'accent' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  accent:
    'bg-sf-accent text-sf-on-accent hover:bg-sf-accent-strong disabled:bg-sf-disabled disabled:text-sf-disabled-text',
  secondary:
    'border border-sf-line bg-sf-button text-sf-text hover:bg-sf-button-hover disabled:bg-sf-disabled disabled:text-sf-disabled-text',
  ghost:
    'bg-transparent text-sf-muted hover:bg-sf-button hover:text-sf-text disabled:text-sf-disabled-text',
  danger:
    'bg-sf-danger text-sf-on-danger hover:opacity-90 disabled:bg-sf-disabled disabled:text-sf-disabled-text',
};

export interface SettingsButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  children: ReactNode;
  /** Leading glyph (e.g. `+` on Add folder). */
  icon?: ReactNode;
}

export function SettingsButton({
  variant = 'secondary',
  children,
  icon,
  className,
  type = 'button',
  ...rest
}: SettingsButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition-colors sm:min-h-9',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
        'disabled:cursor-not-allowed',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
