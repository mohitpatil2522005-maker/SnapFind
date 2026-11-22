//! Numeric stepper (parallel workers): text field with stacked increment /
//! decrement chevrons at the inline-end. Values are entered as Latin digits for
//! editability; display values elsewhere go through `Intl` formatters.

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { ChevronDownIcon, ChevronUpIcon } from '@/components/ui/icons';
import { clamp } from '@/lib/utils/format';

export interface NumberStepperProps {
  value: number;
  onChange(value: number): void;
  min: number;
  max: number;
  step?: number;
  /** Accessible name of the field. */
  label: string;
  increaseLabel: string;
  decreaseLabel: string;
}

export function NumberStepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  increaseLabel,
  decreaseLabel,
}: NumberStepperProps) {
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string): void => {
    const parsed = Number.parseInt(raw.replace(/[^\d-]/g, ''), 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    onChange(clamp(parsed, min, max));
  };

  return (
    <div className="relative w-[116px]">
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit((event.target as HTMLInputElement).value);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            onChange(clamp(value + step, min, max));
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            onChange(clamp(value - step, min, max));
          }
        }}
        className={cn(
          'w-full rounded-lg border border-sf-line bg-sf-field py-2 ps-3 pe-10 text-sf-text',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent',
        )}
      />
      <div className="absolute inset-y-1 end-1 flex flex-col justify-center">
        <button
          type="button"
          aria-label={increaseLabel}
          onClick={() => onChange(clamp(value + step, min, max))}
          className="rounded p-0.5 text-sf-muted hover:bg-sf-button hover:text-sf-text focus-visible:outline-2 focus-visible:outline-sf-accent"
        >
          <ChevronUpIcon className="size-4" />
        </button>
        <button
          type="button"
          aria-label={decreaseLabel}
          onClick={() => onChange(clamp(value - step, min, max))}
          className="rounded p-0.5 text-sf-muted hover:bg-sf-button hover:text-sf-text focus-visible:outline-2 focus-visible:outline-sf-accent"
        >
          <ChevronDownIcon className="size-4" />
        </button>
      </div>
    </div>
  );
}