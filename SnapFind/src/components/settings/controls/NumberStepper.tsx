//! Number stepper for parallel workers: stacked chevrons, clamped range,
//! keyboard support (arrows, PageUp/PageDown), Latin digits for editability
//! (docs/settings-windows-plan.md §6.3 — display values localize; inputs stay
//! Latin). Logical layout; no RTL overrides needed.

import { useState } from 'react';
import { cn } from '@/lib/utils/cn';

function Chevron({ up }: { up: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 8" className="h-2 w-3" fill="none">
      <path
        d={up ? 'M1.5 6 6 1.5 10.5 6' : 'M1.5 2 6 6.5 10.5 2'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NumberStepper({
  value,
  min,
  max,
  onChange,
  increaseLabel,
  decreaseLabel,
  summary,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** aria-labels for the chevron buttons. */
  increaseLabel: string;
  decreaseLabel: string;
  /** Localized count shown under the stepper, e.g. "6 workers". */
  summary?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? String(value);
  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const next = Number.isNaN(parsed) ? value : Math.min(max, Math.max(min, parsed));
    setDraft(null);
    if (next !== value) onChange(next);
  };
  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, value + delta));
    if (next !== value) onChange(next);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div
        className={cn(
          'flex items-center rounded-lg border border-sf-line bg-sf-field',
          disabled && 'opacity-60',
        )}
      >
        {/* Mobile: side buttons with 44px targets flank the input; the compact
            stacked chevrons below are the sm+ presentation. */}
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={disabled || value <= min}
          onClick={() => step(-1)}
          className="order-1 flex min-h-11 min-w-11 items-center justify-center rounded-l-lg text-sf-muted hover:bg-sf-button hover:text-sf-text disabled:text-sf-disabled-text sm:hidden"
        >
          <Chevron up={false} />
        </button>
        <input
          type="text"
          inputMode="numeric"
          aria-label={`${summary ?? ''}`.trim() || undefined}
          disabled={disabled}
          value={display}
          onChange={(e) => {
            if (/^\d*$/.test(e.target.value)) setDraft(e.target.value);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit((e.target as HTMLInputElement).value);
            } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
              e.preventDefault();
              step(e.key === 'PageUp' ? 5 : 1);
            } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
              e.preventDefault();
              step(e.key === 'PageDown' ? -5 : -1);
            }
          }}
          className="order-2 w-12 bg-transparent px-2 py-1.5 text-center text-sm text-sf-text focus:outline-none"
        />
        <button
          type="button"
          aria-label={increaseLabel}
          disabled={disabled || value >= max}
          onClick={() => step(1)}
          className="order-3 flex min-h-11 min-w-11 items-center justify-center rounded-r-lg text-sf-muted hover:bg-sf-button hover:text-sf-text disabled:text-sf-disabled-text sm:hidden"
        >
          <Chevron up />
        </button>
        <div className="order-4 hidden flex-col sm:flex">
          <button
            type="button"
            aria-label={increaseLabel}
            disabled={disabled || value >= max}
            onClick={() => step(1)}
            className="flex h-4 w-6 items-center justify-center rounded-t-md text-sf-muted hover:bg-sf-button hover:text-sf-text disabled:text-sf-disabled-text"
          >
            <Chevron up />
          </button>
          <button
            type="button"
            aria-label={decreaseLabel}
            disabled={disabled || value <= min}
            onClick={() => step(-1)}
            className="flex h-4 w-6 items-center justify-center rounded-b-md text-sf-muted hover:bg-sf-button hover:text-sf-text disabled:text-sf-disabled-text"
          >
            <Chevron up={false} />
          </button>
        </div>
      </div>
      {summary !== undefined && <span className="text-xs text-sf-muted">{summary}</span>}
    </div>
  );
}
