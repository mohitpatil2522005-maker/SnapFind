//! Cloud OCR fallback settings (Advanced).
//!
//! Off by default. When enabled *and* an endpoint URL is set, a failed
//! local OCR job retries once against the user's own endpoint (their
//! Supabase Edge Function holds the Azure key — SnapFind ships with no
//! credentials). The backend contract lives in `ocr/cloud.rs`.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { CloudIcon } from '@/components/ui/icons';
import { SettingRow } from './controls/SettingRow';
import { SettingsButton } from './controls/SettingsButton';
import { ToggleSwitch } from './controls/ToggleSwitch';

const FIELD_CLASS =
  'min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text ' +
  'placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-sf-accent';

export function CloudOcrSettings() {
  const { t } = useI18n();
  const enabled = useSelector(() => settingsStore.cloud_ocr_enabled.get()) === 'true';
  const savedEndpoint = useSelector(() => settingsStore.cloud_ocr_endpoint.get());
  const [endpoint, setEndpoint] = useState(savedEndpoint);

  useEffect(() => {
    setEndpoint(savedEndpoint);
  }, [savedEndpoint]);

  const dirty = endpoint.trim() !== savedEndpoint.trim();

  return (
    <>
      <SettingRow
        as="div"
        icon={<CloudIcon />}
        title={t('advanced.cloudOcrTitle')}
        description={t('advanced.cloudOcrDesc')}
        trailing={
          <ToggleSwitch
            label={t('advanced.cloudOcrTitle')}
            checked={enabled}
            onCheckedChange={(checked) =>
              updateSetting('cloud_ocr_enabled', checked ? 'true' : 'false')
            }
          />
        }
      />
      <SettingRow
        as="div"
        title={t('advanced.cloudOcrEndpoint')}
        description={t('advanced.cloudOcrWarn')}
        footer={
          <span className="flex w-full min-w-0 items-center gap-2">
            <input
              type="url"
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              onBlur={() => {
                if (dirty) updateSetting('cloud_ocr_endpoint', endpoint.trim());
              }}
              placeholder="https://your-project.supabase.co/functions/v1/azure-ocr"
              aria-label={t('advanced.cloudOcrEndpoint')}
              className={FIELD_CLASS}
            />
            <SettingsButton
              variant="accent"
              disabled={!dirty}
              onClick={() => updateSetting('cloud_ocr_endpoint', endpoint.trim())}
            >
              {t('advanced.cloudOcrSave')}
            </SettingsButton>
          </span>
        }
      />
    </>
  );
}
