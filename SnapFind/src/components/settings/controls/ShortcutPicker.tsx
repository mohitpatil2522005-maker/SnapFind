//! Keyboard shortcut editor: modifier chips (Win / Ctrl / Alt / Shift) + key
//! menu, as in the settings design. Chip labels are physical key names and are
//! deliberately **not** translated (localization contract §6.2); the chord is
//! serialized as `Win+Ctrl+Alt+Shift+S` for the backend.

import { cn } from '@/lib/utils/cn';
import { ChevronDownIcon } from '@/components/ui/icons';

export type ShortcutModifier = 'win' | 'ctrl' | 'alt' | 'shift';

export interface ShortcutValue {
  modifiers: ShortcutModifier[];
  key: string;
}

const MODIFIER_ORDER: readonly ShortcutModifier[] = ['win', 'ctrl', 'alt', 'shift'];

/** Physical key caps — untranslated by design. */
export const SHORTCUT_MODIFIER_LABELS: Record<ShortcutModifier, string> = {
  win: 'Win',
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
};

export const SHORTCUT_KEYS: readonly string[] = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ...'0123456789',
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
];

export function formatShortcut(value: ShortcutValue): string {
  const modifiers = MODIFIER_ORDER.filter((modifier) => value.modifiers.includes(modifier)).map(
    (modifier) => SHORTCUT_MODIFIER_LABELS[modifier],
  );
  return [...modifiers, value.key].join('+');
}

export function parseShortcut(chord: string): ShortcutValue {
  const parts = chord
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  const modifiers: ShortcutModifier[] = [];
  let key = 'S';
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'win' || lower === 'super' || lower === 'meta') {
      modifiers.push('win');
    } else if (lower === 'ctrl' || lower === 'control' || lower === 'cmdorctrl') {
      modifiers.push('ctrl');
    } else if (lower === 'alt') {
      modifiers.push('alt');
    } else if (lower === 'shift') {
      modifiers.push('shift');
    } else {
      key = part.toUpperCase();
    }
  }
  return {
    modifiers: MODIFIER_ORDER.filter((modifier) => modifiers.includes(modifier)),
    key: SHORTCUT_KEYS.includes(key) ? key : 'S',
  };
}

export interface ShortcutPickerProps {
  value: ShortcutValue;
  onChange(value: ShortcutValue): void;
  /** Accessible name of the key menu. */
  keyLabel: string;
}

export function ShortcutPicker({ value, onChange, keyLabel }: ShortcutPickerProps) {
  const toggleModifier = (modifier: ShortcutModifier): void => {
    const has = value.modifiers.includes(modifier);
    onChange({
      ...value,
      modifiers: has
        ? value.modifiers.filter((item) => item !== modifier)
        : [...value.modifiers, modifier],
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {MODIFIER_ORDER.map((modifier) => {
        const active = value.modifiers.includes(modifier);
        return (
          <button
            key={modifier}
            type="button"
            aria-pressed={active}
            onClick={() => toggleModifier(modifier)}
            className={cn(
              'min-h-11 rounded-lg px-4 py-2 font-mono text-sm font-medium transition-colors sm:min-h-9',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
              active
                ? 'bg-sf-accent text-sf-on-accent'
                : 'border border-sf-line bg-sf-button text-sf-text hover:bg-sf-button-hover',
            )}
          >
            {SHORTCUT_MODIFIER_LABELS[modifier]}
          </button>
        );
      })}
      <span aria-hidden="true" className="px-1 font-mono text-sf-muted">
        +
      </span>
      <div className="relative">
        <select
          aria-label={keyLabel}
          value={value.key}
          onChange={(event) => onChange({ ...value, key: event.target.value })}
          className={cn(
            'min-h-11 appearance-none rounded-lg border border-sf-line bg-sf-field py-2 ps-4 pe-10 font-mono text-sm text-sf-text sm:min-h-9',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent',
          )}
        >
          {SHORTCUT_KEYS.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-sf-muted" />
      </div>
    </div>
  );
}
