//! Switch component — accessible toggle styled as a switch.

import * as React from 'react';
import { cn } from '@/lib/utils/cn';

interface SwitchProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label?: string;
  onChange?: (checked: boolean) => void;
}

const Switch = React.forwardRef<HTMLInputElement, SwitchProps>(
  function Switch({ className, label, checked, onChange, ...props }, ref) {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange?.(e.target.checked);
    };
    return (
      <label
        className={cn(
          'inline-flex items-center cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
      >
        <input
          type="checkbox"
          ref={ref}
          checked={checked}
          onChange={handleChange}
          className="sr-only peer"
          {...props}
        />
        <span
          className={cn(
            'inline-block h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-ring peer-focus:ring-offset-2 peer-checked:bg-indigo-600 peer-checked:translate-x-full peer-unchecked:bg-slate-200 dark:peer-unchecked:bg-slate-700',
            checked ? 'translate-x-full' : 'translate-x-0'
          )}
        >
          <span className="sr-only">{label ?? ''}</span>
        </span>
      </label>
    );
  }
);
Switch.displayName = 'Switch';

export { Switch };