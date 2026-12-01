//! Account settings: who is signed in, the local-only choice, and the way back
//! to the launch sign-in screen.
//!
//! The launch gate already guarantees one of two states here — an unlocked
//! Supabase session or local-only mode — so this window never has to render a
//! third "signed out" form (the gate does that).

import { useI18n } from '@/lib/i18n';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { CloudIcon, UserIcon } from '@/components/ui/icons';
import { useAuth } from '@/components/auth/AuthProvider';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SettingsButton } from '../controls/SettingsButton';

export function AccountWindow(_props: SectionWindowProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const signedIn = auth.status === 'unlocked' && auth.email !== null;

  return (
    <SettingsWindowShell
      title={t('account.title')}
      subtitle={t('account.subtitle')}
      onBack={() => void openSettingsWindow('hub')}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<UserIcon />}
          title={t('account.status')}
          description={
            signedIn ? t('account.signedInAs', { email: auth.email ?? '' }) : t('account.localOnly')
          }
          footer={
            !signedIn ? (
              <span className="block text-xs leading-relaxed text-sf-muted">
                {t('account.localOnlyDesc')}
              </span>
            ) : undefined
          }
          trailing={
            signedIn ? (
              <SettingsButton variant="ghost" onClick={() => void auth.signOut()}>
                {t('account.signOut')}
              </SettingsButton>
            ) : auth.configMissing ? undefined : (
              <SettingsButton variant="accent" onClick={() => void auth.exitLocalOnly()}>
                {t('account.signIn')}
              </SettingsButton>
            )
          }
        />

        {auth.configMissing ? (
          <SettingRow
            as="div"
            icon={<CloudIcon />}
            title={t('auth.configMissingTitle')}
            description={t('account.configMissing')}
          />
        ) : null}
      </div>
    </SettingsWindowShell>
  );
}
