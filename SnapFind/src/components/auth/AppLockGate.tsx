//! App-lock gate for the main window (Phase 0).
//!
//! When a PIN is configured the library stays unmounted behind this
//! screen until the PIN verifies in Rust. Auto-lock tracks idle time
//! (pointer/keyboard activity resets the timer, checked every 15s).
//! Settings windows pass `enabled={false}` and never show the gate.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { ShieldIcon } from '@/components/ui/icons';
import { SettingsButton } from '@/components/settings/controls/SettingsButton';
import {
  appLock$,
  initAppLock,
  isAutoLockDue,
  lockAppNow,
  noteAppActivity,
  unlockApp,
} from '@/state/app-lock';

const FIELD_CLASS =
  'min-h-11 w-full rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text ' +
  'placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-sf-accent';

export function AppLockGate({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { t } = useI18n();
  const checked = useSelector(() => appLock$.checked.get());
  const configured = useSelector(() => appLock$.configured.get());
  const locked = useSelector(() => appLock$.locked.get());
  const [pin, setPin] = useState('');
  const [incorrect, setIncorrect] = useState(false);
  const lastNoteRef = useRef(0);

  useEffect(() => {
    if (enabled) void initAppLock();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !checked || !configured || locked) return;
    const note = (): void => {
      const now = Date.now();
      if (now - lastNoteRef.current < 1000) return;
      lastNoteRef.current = now;
      noteAppActivity(now);
    };
    const tick = (): void => {
      if (isAutoLockDue(appLock$.get(), Date.now())) lockAppNow();
    };
    window.addEventListener('pointerdown', note);
    window.addEventListener('keydown', note);
    const timer = window.setInterval(tick, 15_000);
    return () => {
      window.removeEventListener('pointerdown', note);
      window.removeEventListener('keydown', note);
      window.clearInterval(timer);
    };
  }, [enabled, checked, configured, locked]);

  if (!enabled) return <>{children}</>;
  // Status not known yet: render nothing rather than flashing the library.
  if (!checked) return null;
  if (!locked) return <>{children}</>;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await unlockApp(pin);
    if (ok) {
      setPin('');
      setIncorrect(false);
    } else {
      setIncorrect(true);
      setPin('');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-sf-bg p-4">
      <form
        className="w-full max-w-sm rounded-xl border border-sf-line bg-sf-card p-6 shadow-sm"
        onSubmit={(event) => void submit(event)}
      >
        <div className="mb-3 text-sf-muted" aria-hidden="true">
          <ShieldIcon />
        </div>
        <h1 className="text-base font-semibold text-sf-text">{t('lock.title')}</h1>
        <p className="mt-1 text-[13px] leading-[1.45] text-sf-muted">{t('lock.desc')}</p>
        <label className="mt-4 block text-[13px] font-medium text-sf-text" htmlFor="app-lock-pin">
          {t('lock.pinLabel')}
        </label>
        <input
          id="app-lock-pin"
          type="password"
          value={pin}
          onChange={(event) => {
            setPin(event.target.value);
            setIncorrect(false);
          }}
          autoComplete="current-password"
          autoFocus
          className={FIELD_CLASS}
        />
        {incorrect ? (
          <p className="mt-2 text-xs text-sf-danger" role="alert" data-testid="app-lock-error">
            {t('lock.incorrect')}
          </p>
        ) : null}
        <SettingsButton
          type="submit"
          variant="accent"
          disabled={pin.length === 0}
          className="mt-3 w-full"
        >
          {t('lock.unlock')}
        </SettingsButton>
      </form>
    </div>
  );
}
