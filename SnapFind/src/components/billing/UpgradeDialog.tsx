//! Upgrade dialog: SnapFind plans from docs/design-plan.md tiers.
//!
//! Cloud users pay through Razorpay (UPI/card) via the
//! `create-payment-order` / `verify-payment` Edge Functions; on success the
//! entitlement is refreshed and the dialog closes. On-device accounts have
//! no cloud profile to attach a payment to, so they are routed to create a
//! cloud account first (their local trial keeps running meanwhile).

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useAuth } from '@/components/auth/AuthProvider';
import { CheckIcon } from '@/components/ui/icons';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { PLANS, startCheckout, type PlanKey } from '@/lib/billing';
import { closeUpgradeDialog, upgrade$ } from '@/state/upgrade';
import { cn } from '@/lib/utils/cn';

const PLAN_NAME_KEYS: Record<PlanKey, MessageKey> = {
  plus_monthly: 'billing.plan.plusMonthly',
  plus_yearly: 'billing.plan.plusYearly',
  pro_monthly: 'billing.plan.proMonthly',
  studio_monthly: 'billing.plan.studioMonthly',
  studio_yearly: 'billing.plan.studioYearly',
};

const FEATURE_KEYS: ReadonlyArray<MessageKey> = [
  'billing.feature.unlimited',
  'billing.feature.languages',
  'billing.feature.collections',
];

export function UpgradeDialog() {
  const { t } = useI18n();
  const auth = useAuth();
  const open = useSelector(() => upgrade$.open.get());
  const [busyPlan, setBusyPlan] = useState<PlanKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!open) return null;

  const cloudUser = auth.userId !== null && auth.userId !== undefined;

  const subscribe = async (planKey: PlanKey): Promise<void> => {
    setBusyPlan(planKey);
    setError(null);
    const outcome = await startCheckout(planKey);
    setBusyPlan(null);
    if (outcome === 'success') {
      await auth.refreshEntitlement();
      closeUpgradeDialog();
    } else if (outcome === 'not_configured') {
      setError('billing.notConfigured');
    } else if (outcome === 'failed') {
      setError('billing.failed');
    }
    // 'cancelled' keeps the dialog open without an error.
  };

  const goCreateCloudAccount = (): void => {
    closeUpgradeDialog();
    void auth.signOut();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={() => closeUpgradeDialog()}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('billing.title')}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl border border-sf-line bg-sf-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sf-text shadow-xl sm:rounded-3xl"
      >
        <div className="mx-auto h-1 w-9 rounded-full bg-sf-muted/40 sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{t('billing.title')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-sf-muted">{t('billing.desc')}</p>
          </div>
          <button
            type="button"
            onClick={() => closeUpgradeDialog()}
            aria-label={t('common.close')}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-sf-muted hover:bg-sf-card-hover hover:text-sf-text focus-visible:outline-2 focus-visible:outline-sf-accent"
          >
            ✕
          </button>
        </div>

        <ul className="space-y-1.5">
          {FEATURE_KEYS.map((key) => (
            <li key={key} className="flex items-center gap-2 text-sm text-sf-secondary">
              <CheckIcon className="size-4 shrink-0 text-sf-positive" />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>

        {cloudUser ? (
          <div className="space-y-2.5">
            {PLANS.map((plan) => (
              <div
                key={plan.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sf-line bg-sf-field px-4 py-3"
              >
                <span className="text-sm font-semibold text-sf-text">
                  {t(PLAN_NAME_KEYS[plan.key])}
                </span>
                <button
                  type="button"
                  disabled={busyPlan !== null}
                  onClick={() => void subscribe(plan.key)}
                  className={cn(
                    'inline-flex min-h-11 items-center justify-center rounded-lg bg-sf-accent px-4 text-sm font-medium text-sf-on-accent',
                    'hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                  )}
                >
                  {busyPlan === plan.key ? t('billing.processing') : t('billing.subscribe')}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-sf-muted">{t('billing.localNote')}</p>
            <button
              type="button"
              onClick={goCreateCloudAccount}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-sf-accent px-4 text-sm font-semibold text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
            >
              {t('billing.createCloudAccount')}
            </button>
          </div>
        )}

        {error ? (
          <p role="alert" className="text-sm text-sf-danger">
            {t(error)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
