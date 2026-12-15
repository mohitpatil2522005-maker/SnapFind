//! Account settings: who is signed in, the local-only choice, and the way back
//! to the launch sign-in screen.
//!
//! The launch gate already guarantees one of two states here — an unlocked
//! Supabase session or local-only mode — so this window never has to render a
//! third "signed out" form (the gate does that).

import { useI18n } from '@/lib/i18n';
import { daysRemaining } from '@/lib/billing';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { openUpgradeDialog } from '@/state/upgrade';
import { CloudIcon, LayersIcon, UserIcon } from '@/components/ui/icons';
import { useAuth } from '@/components/auth/AuthProvider';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SettingsButton } from '../controls/SettingsButton';

export function AccountWindow({ embedded, embeddedOnBack }: SectionWindowProps) {
  const { t, fmt } = useI18n();
  const auth = useAuth();
  const tier = auth.tier ?? 'free';
  const trialDays = daysRemaining(auth.entitlement?.trialEndsAt ?? auth.localTrialEndsAt ?? null);
  const planDescription =
    tier !== 'free' && auth.entitlement?.currentPeriodEnd
      ? t('account.planActive', {
          plan: t(tier === 'pro' ? 'billing.tier.pro' : 'billing.tier.plus'),
          date: fmt.date(new Date(auth.entitlement.currentPeriodEnd)),
        })
      : trialDays !== null && trialDays > 0
        ? t('account.planTrial', { days: trialDays })
        : t('account.planFree');
  const signedIn =
    auth.status === 'unlocked' && (auth.email !== null || (auth.localAccount ?? null) !== null);
  const displayName = auth.localAccount ?? auth.email ?? '';

  return (
    <SettingsWindowShell
      title={t('account.title')}
      subtitle={t('account.subtitle')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-3">
        {signedIn ? (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-sf-line bg-sf-card px-5 py-4 shadow-xs dark:shadow-none">
            <span
              aria-hidden="true"
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sf-accent-soft text-base font-bold text-sf-accent"
            >
              {(displayName.charAt(0) || '?').toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-sf-text">
                {auth.localAccount
                  ? auth.localAccount
                  : t('account.signedInAs', { email: auth.email ?? '' })}
              </span>
              <span className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-sf-badge-local-bg px-2.5 py-0.5 text-[11px] font-semibold text-sf-badge-local-text">
                  {t('account.signedInBadge')}
                </span>
              </span>
            </span>
            <SettingsButton variant="ghost" onClick={() => void auth.signOut()}>
              {t('account.signOut')}
            </SettingsButton>
          </div>
        ) : (
          <SettingRow
            as="div"
            icon={<UserIcon />}
            title={t('account.status')}
            description={t('account.localOnly')}
            footer={
              <span className="block text-xs leading-relaxed text-sf-muted">
                {t('account.localOnlyDesc')}
              </span>
            }
            trailing={
              auth.configMissing ? undefined : (
                <SettingsButton variant="accent" onClick={() => void auth.exitLocalOnly()}>
                  {t('account.signIn')}
                </SettingsButton>
              )
            }
          />
        )}

        <SettingRow
          as="div"
          icon={<LayersIcon />}
          title={t('account.plan')}
          description={planDescription}
          trailing={
            tier === 'free' ? (
              <SettingsButton variant="accent" onClick={() => openUpgradeDialog()}>
                {t('account.upgrade')}
              </SettingsButton>
            ) : undefined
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
