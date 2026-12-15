//! Button primitive aligned with Section 2 [02] Primary & Secondary Buttons.

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-sf-accent text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-sf-focus disabled:opacity-50',
  secondary:
    'border border-sf-line bg-sf-card text-sf-text hover:bg-sf-card-hover focus-visible:outline-sf-focus',
  ghost: 'bg-transparent text-sf-accent hover:bg-sf-accent-soft focus-visible:outline-sf-focus',
  outline:
    'border border-sf-line bg-sf-card text-sf-text hover:bg-sf-card-hover focus-visible:outline-sf-focus',
  danger:
    'border border-sf-danger/45 bg-sf-danger/14 text-sf-danger hover:bg-sf-danger/22 focus-visible:outline-sf-danger',
};

const SIZES: Record<Size, string> = {
  // 44px touch targets on mobile (most users), compact heights from sm up.
  sm: 'h-11 px-3 text-xs sm:h-8',
  md: 'h-11 px-4 text-sm sm:h-10',
  lg: 'h-12 px-5 text-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-[10px] font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
