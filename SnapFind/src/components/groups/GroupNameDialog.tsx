//! Modal that asks the user what to call a photo group before it is created
//! (or renamed). Names are SnapFind-only: nothing is renamed on disk.

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export interface GroupNameDialogProps {
  open: boolean;
  /** Heading, e.g. "What should this folder be called?" */
  title: string;
  description?: string;
  placeholder?: string;
  /** Pre-filled value (rename) or the suggested default (create). */
  initialValue?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Shown when the user submits an empty name. */
  emptyLabel: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

export function GroupNameDialog({
  open,
  title,
  description,
  placeholder,
  initialValue = '',
  confirmLabel,
  cancelLabel,
  emptyLabel,
  onSubmit,
  onCancel,
}: GroupNameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setValue(initialValue);
    setTouched(false);
    // Focus after the dialog mounts so typing goes straight into the field.
    const id = window.setTimeout(() => inputRef.current?.select(), 0);
    return () => window.clearTimeout(id);
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const trimmed = value.trim();
  const invalid = touched && trimmed.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-name-title"
        data-testid="group-name-dialog"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (!trimmed) return;
          onSubmit(trimmed);
        }}
      >
        <h2
          id="group-name-title"
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{description}</p>
        ) : null}

        <label
          htmlFor="group-name-input"
          className="mt-4 block text-xs font-medium uppercase tracking-wide text-slate-500"
        >
          {placeholder ?? title}
        </label>
        <input
          id="group-name-input"
          ref={inputRef}
          data-testid="group-name-input"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={80}
          autoFocus
          placeholder={placeholder}
          aria-invalid={invalid}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        {invalid ? (
          <p role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
            {emptyLabel}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="submit" size="sm">
            {confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
