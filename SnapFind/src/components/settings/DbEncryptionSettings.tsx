//! Local database encryption settings (Advanced).
//!
//! Honest states only: on plain builds the panel says the database is
//! stored unencrypted and offers nothing to press. On `--features
//! encrypted` builds it drives the existing Rust commands
//! (`set_db_passphrase` re-keys the SQLCipher database and saves the
//! passphrase in the OS keyring; `remove_db_passphrase` decrypts in
//! place). The passphrase itself never leaves this component's state —
//! the backend exposes only available/configured booleans.

import { useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import {
  dbEncryptionAvailable,
  dbPassphraseConfigured,
  removeDbPassphrase,
  setDbPassphrase,
} from '@/tauri/commands';
import { ShieldIcon } from '@/components/ui/icons';
import { SettingRow } from './controls/SettingRow';
import { SettingsButton } from './controls/SettingsButton';

const FIELD_CLASS =
  'min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text ' +
  'placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-sf-accent';

type Status = 'short' | 'mismatch' | 'done' | 'error' | null;

export function DbEncryptionSettings() {
  const { t } = useI18n();
  // null = still asking the backend; false also covers invoke failures
  // (browser preview / plain build), which render the plain-build copy.
  const [available, setAvailable] = useState<boolean | null>(null);
  const [configured, setConfigured] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [armRemove, setArmRemove] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [isAvailable, isConfigured] = await Promise.all([
          dbEncryptionAvailable(),
          dbPassphraseConfigured(),
        ]);
        if (!alive) return;
        setAvailable(isAvailable);
        setConfigured(isConfigured && isAvailable);
      } catch {
        if (alive) setAvailable(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Two-step confirm expires, same pattern as the reset button above.
  useEffect(() => {
    if (!armRemove) return;
    const timer = window.setTimeout(() => setArmRemove(false), 5000);
    return () => window.clearTimeout(timer);
  }, [armRemove]);

  const save = async (): Promise<void> => {
    if (passphrase.length < 8) {
      setStatus('short');
      return;
    }
    if (passphrase !== confirm) {
      setStatus('mismatch');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      await setDbPassphrase(passphrase);
      setPassphrase('');
      setConfirm('');
      setConfigured(true);
      setArmRemove(false);
      setStatus('done');
    } catch {
      setStatus('error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy(true);
    setStatus(null);
    try {
      await removeDbPassphrase();
      setConfigured(false);
      setArmRemove(false);
      setStatus('done');
    } catch {
      setStatus('error');
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    status === 'short'
      ? t('advanced.encTooShort')
      : status === 'mismatch'
        ? t('advanced.encMismatch')
        : status === 'done'
          ? t('advanced.encDone')
          : status === 'error'
            ? t('advanced.encError')
            : null;

  return (
    <>
      <SettingRow
        as="div"
        icon={<ShieldIcon />}
        title={t('advanced.encTitle')}
        description={
          available === true
            ? t('advanced.encDescAvail')
            : available === false
              ? t('advanced.encDescPlain')
              : undefined
        }
      />
      {available === true ? (
        <SettingRow
          as="div"
          title={t('advanced.encPass')}
          description={configured ? t('advanced.encConfigured') : undefined}
          footer={
            <span className="flex w-full min-w-0 flex-col gap-2">
              <span className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  placeholder={t('advanced.encPass')}
                  aria-label={t('advanced.encPass')}
                  autoComplete="new-password"
                  className={FIELD_CLASS}
                />
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder={t('advanced.encConfirm')}
                  aria-label={t('advanced.encConfirm')}
                  autoComplete="new-password"
                  className={FIELD_CLASS}
                />
                <SettingsButton
                  variant="accent"
                  data-testid="db-enc-set"
                  disabled={busy || passphrase.length === 0}
                  onClick={() => void save()}
                >
                  {configured ? t('advanced.encChange') : t('advanced.encSetSave')}
                </SettingsButton>
                {configured ? (
                  <SettingsButton
                    variant="danger"
                    data-testid="db-enc-remove"
                    disabled={busy}
                    onClick={() => (armRemove ? void remove() : setArmRemove(true))}
                  >
                    {armRemove ? t('advanced.encRemoveArm') : t('advanced.encRemove')}
                  </SettingsButton>
                ) : null}
              </span>
              {configured ? (
                <span className="block text-xs text-sf-muted">{t('advanced.encRemoveWarn')}</span>
              ) : null}
              {statusText !== null ? (
                <span
                  className="block text-xs text-sf-muted"
                  role="status"
                  data-testid="db-enc-status"
                >
                  {statusText}
                </span>
              ) : null}
            </span>
          }
        />
      ) : null}
    </>
  );
}
