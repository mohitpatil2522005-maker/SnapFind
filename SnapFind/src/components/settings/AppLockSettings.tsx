//! App-lock settings (Advanced): set/change/disable the window PIN and
//! pick the idle timeout. The PIN is verified and hashed only in Rust
//! (`commands/settings.rs`); this panel never sees the stored hash.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { setAppLockConfigured } from '@/state/app-lock';
import {
  clearAppLockPin,
  getAppLockStatus,
  setAppLockPin,
  type AppLockStatus,
} from '@/tauri/commands';
import { ShieldIcon } from '@/components/ui/icons';
import { SettingRow } from './controls/SettingRow';
import { SettingsButton } from './controls/SettingsButton';

const FIELD_CLASS =
  'min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text ' +
  'placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-sf-accent';

type Status = 'short' | 'mismatch' | 'done' | 'error' | 'wrongCurrent' | null;

const MIN_PIN = 4;
const MAX_PIN = 64;
const TIMEOUT_OPTIONS = [0, 1, 5, 15] as const;

export function AppLockSettings() {
  const { t } = useI18n();
  const timeoutSetting = useSelector(() => settingsStore.app_lock_timeout_minutes.get());
  const [status, setStatus] = useState<AppLockStatus | null>(null);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [armDisable, setArmDisable] = useState(false);
  const [message, setMessage] = useState<Status>(null);

  useEffect(() => {
    let alive = true;
    void getAppLockStatus()
      .then((loaded) => {
        if (alive) setStatus(loaded);
      })
      .catch(() => {
        if (alive) setStatus({ configured: false, timeoutMinutes: 5 });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!armDisable) return;
    const timer = window.setTimeout(() => setArmDisable(false), 5000);
    return () => window.clearTimeout(timer);
  }, [armDisable]);

  const configured = status?.configured === true;
  const timeoutMinutes = Number.parseInt(timeoutSetting, 10) || 0;

  const savePin = async (): Promise<void> => {
    const length = Array.from(newPin).length;
    if (length < MIN_PIN || length > MAX_PIN) {
      setMessage('short');
      return;
    }
    if (newPin !== confirmPin) {
      setMessage('mismatch');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await setAppLockPin(newPin);
      setNewPin('');
      setConfirmPin('');
      setCurrentPin('');
      setArmDisable(false);
      setStatus((current) => ({ configured: true, timeoutMinutes: current?.timeoutMinutes ?? 5 }));
      setAppLockConfigured(true);
      setMessage('done');
    } catch {
      setMessage('error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      await clearAppLockPin(currentPin);
      setCurrentPin('');
      setArmDisable(false);
      setStatus((current) => ({ configured: false, timeoutMinutes: current?.timeoutMinutes ?? 5 }));
      setAppLockConfigured(false);
      setMessage('done');
    } catch {
      setMessage('wrongCurrent');
    } finally {
      setBusy(false);
    }
  };

  const changeTimeout = (minutes: number): void => {
    updateSetting('app_lock_timeout_minutes', String(minutes));
    setAppLockConfigured(configured, minutes);
  };

  const messageText =
    message === 'short'
      ? t('lock.tooShort')
      : message === 'mismatch'
        ? t('advanced.encMismatch')
        : message === 'wrongCurrent'
          ? t('lock.wrongCurrent')
          : message === 'done'
            ? t('lock.done')
            : message === 'error'
              ? t('lock.error')
              : null;

  const pinFields = (ariaNew: string, ariaConfirm: string): React.ReactNode => (
    <>
      <input
        type="password"
        value={newPin}
        onChange={(event) => setNewPin(event.target.value)}
        placeholder={ariaNew}
        aria-label={ariaNew}
        autoComplete="new-password"
        className={FIELD_CLASS}
      />
      <input
        type="password"
        value={confirmPin}
        onChange={(event) => setConfirmPin(event.target.value)}
        placeholder={ariaConfirm}
        aria-label={ariaConfirm}
        autoComplete="new-password"
        className={FIELD_CLASS}
      />
    </>
  );

  return (
    <>
      <SettingRow
        as="div"
        icon={<ShieldIcon />}
        title={t('lock.settingsTitle')}
        description={t('lock.settingsDesc')}
        badge={
          <span className="text-xs font-semibold text-sf-muted">
            {configured ? t('lock.configuredShort') : t('lock.notConfiguredShort')}
          </span>
        }
      />
      {status !== null ? (
        <SettingRow
          as="div"
          title={configured ? t('lock.newPin') : t('lock.pinLabel')}
          footer={
            <span className="flex w-full min-w-0 flex-col gap-2">
              <span className="flex flex-wrap items-center gap-2">
                {pinFields(t('lock.newPin'), t('lock.confirmPin'))}
                <SettingsButton
                  variant="accent"
                  data-testid="app-lock-save"
                  disabled={busy || newPin.length === 0}
                  onClick={() => void savePin()}
                >
                  {configured ? t('lock.changeSave') : t('lock.setSave')}
                </SettingsButton>
              </span>
              {configured ? (
                <>
                  <span className="flex flex-wrap items-center gap-2">
                    <label className="text-[13px] text-sf-muted" htmlFor="app-lock-timeout">
                      {t('lock.timeoutLabel')}
                    </label>
                    <select
                      id="app-lock-timeout"
                      data-testid="app-lock-timeout"
                      value={String(timeoutMinutes)}
                      onChange={(event) => changeTimeout(Number.parseInt(event.target.value, 10))}
                      className={FIELD_CLASS}
                    >
                      {TIMEOUT_OPTIONS.map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {minutes === 0
                            ? t('lock.timeoutRestart')
                            : t('lock.timeoutMinutes', { count: minutes })}
                        </option>
                      ))}
                    </select>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={currentPin}
                      onChange={(event) => setCurrentPin(event.target.value)}
                      placeholder={t('lock.currentPin')}
                      aria-label={t('lock.currentPin')}
                      autoComplete="current-password"
                      className={FIELD_CLASS}
                    />
                    <SettingsButton
                      variant="danger"
                      data-testid="app-lock-disable"
                      disabled={busy || currentPin.length === 0}
                      onClick={() => (armDisable ? void disable() : setArmDisable(true))}
                    >
                      {armDisable ? t('lock.disableArm') : t('lock.disable')}
                    </SettingsButton>
                  </span>
                </>
              ) : null}
              {messageText !== null ? (
                <span
                  className="block text-xs text-sf-muted"
                  role="status"
                  data-testid="app-lock-status"
                >
                  {messageText}
                </span>
              ) : null}
            </span>
          }
        />
      ) : null}
    </>
  );
}
