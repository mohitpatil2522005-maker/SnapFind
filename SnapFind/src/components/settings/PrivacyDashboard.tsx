//! Privacy dashboard (Advanced): one honest read-only summary of what
//! leaves this PC and what protects the local library. Every row is fed
//! by an existing status command or setting — nothing here toggles
//! anything, and nothing is inferred. "Not configured" rows mean the
//! feature cannot send anything in this build.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore } from '@/state/settings';
import {
  dbEncryptionAvailable,
  dbPassphraseConfigured,
  getAppLockStatus,
  getSemanticStatus,
} from '@/tauri/commands';
import { getAuthConfig } from '@/lib/supabase';
import { CloudIcon, ShieldIcon } from '@/components/ui/icons';
import { SettingsSectionHeading } from './SettingsWindowShell';
import { SettingRow } from './controls/SettingRow';

interface PrivacySnapshot {
  jinaSending: boolean;
  supabaseConfigured: boolean;
  encryptionAvailable: boolean;
  encryptionConfigured: boolean;
  appLockConfigured: boolean;
}

function Badge({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-sf-badge-optional-bg px-2 py-0.5 text-xs font-semibold text-sf-badge-optional-text">
      {children}
    </span>
  );
}

export function PrivacyDashboard() {
  const { t } = useI18n();
  const cloudOcrEnabled = useSelector(() => settingsStore.cloud_ocr_enabled.get()) === 'true';
  const telemetryEnabled = useSelector(() => settingsStore.telemetry_enabled.get()) === 'true';
  const crashEnabled = useSelector(() => settingsStore.crash_reporting_enabled.get()) === 'true';
  const [snapshot, setSnapshot] = useState<PrivacySnapshot | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const settle = <T,>(promise: Promise<T>, fallback: T): Promise<T> =>
        promise.catch(() => fallback);
      const [semantic, auth, encAvailable, encConfigured, lock] = await Promise.all([
        settle(getSemanticStatus(), null),
        settle(getAuthConfig(), null),
        settle(dbEncryptionAvailable(), false),
        settle(dbPassphraseConfigured(), false),
        settle(getAppLockStatus(), null),
      ]);
      if (!alive) return;
      setSnapshot({
        jinaSending:
          semantic !== null &&
          semantic.keyConfigured &&
          (semantic.meaningEnabled || semantic.visualEnabled),
        supabaseConfigured: auth?.configured === true,
        encryptionAvailable: encAvailable,
        encryptionConfigured: encAvailable && encConfigured,
        appLockConfigured: lock?.configured === true,
      });
    })();
    return () => {
      alive = false;
    };
  }, []);

  const onOff = (on: boolean): string => t(on ? 'privacy.on' : 'privacy.off');

  return (
    <>
      <SettingsSectionHeading>{t('privacy.title')}</SettingsSectionHeading>

      <SettingRow
        as="div"
        icon={<ShieldIcon />}
        title={t('privacy.localTitle')}
        description={t('privacy.localDesc')}
        badge={<Badge>{t('privacy.localOnly')}</Badge>}
      />
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<CloudIcon />}
          title={t('privacy.jinaTitle')}
          description={t('privacy.jinaDesc')}
          badge={
            <Badge>{snapshot?.jinaSending ? t('privacy.sending') : t('privacy.notSending')}</Badge>
          }
        />
      </div>
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<CloudIcon />}
          title={t('advanced.cloudOcrTitle')}
          description={t('privacy.cloudOcrDesc')}
          badge={<Badge>{onOff(cloudOcrEnabled)}</Badge>}
        />
      </div>
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<CloudIcon />}
          title={t('privacy.supabaseTitle')}
          description={t('privacy.supabaseDesc')}
          badge={
            <Badge>
              {snapshot?.supabaseConfigured ? t('privacy.configured') : t('privacy.notConfigured')}
            </Badge>
          }
        />
      </div>
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<ShieldIcon />}
          title={t('privacy.telemetryTitle')}
          description={t('privacy.telemetryDesc')}
          badge={<Badge>{onOff(telemetryEnabled || crashEnabled)}</Badge>}
        />
      </div>
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<ShieldIcon />}
          title={t('advanced.encTitle')}
          description={
            snapshot?.encryptionAvailable ? t('advanced.encDescAvail') : t('advanced.encDescPlain')
          }
          badge={
            <Badge>
              {snapshot?.encryptionConfigured
                ? t('privacy.configured')
                : t('privacy.notConfigured')}
            </Badge>
          }
        />
      </div>
      <div className="mt-3">
        <SettingRow
          as="div"
          icon={<ShieldIcon />}
          title={t('lock.settingsTitle')}
          description={t('lock.settingsDesc')}
          badge={
            <Badge>
              {snapshot?.appLockConfigured
                ? t('lock.configuredShort')
                : t('lock.notConfiguredShort')}
            </Badge>
          }
        />
      </div>
    </>
  );
}
