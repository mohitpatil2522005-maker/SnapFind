//! Billing entitlements (docs/billing-plan.md, docs/design-plan.md tiers).
//!
//! Model: every account gets a 3-day trial with Plus-equivalent access
//! (`profiles.trial_ends_at`, set by the signup trigger; local accounts use
//! a device-side trial timestamp). After the trial, only an active paid
//! period (`subscription_status = 'active'` and `current_period_end` in the
//! future) keeps Plus/Pro. Otherwise the account is on the **Free** tier:
//! local OCR and search always keep working (a downgrade never deletes or
//! locks local data), but new indexing stops at the image limit and
//! gallery sharing needs a paid tier.
//!
//! Payments run through Razorpay (UPI-first for India) via the
//! `create-payment-order` / `verify-payment` Edge Functions; the plan
//! amounts below must match those functions and docs/billing-plan.md.

import { getSupabase } from '@/lib/supabase';

export type Tier = 'free' | 'plus' | 'pro' | 'studio';

export type PlanKey =
  'plus_monthly' | 'plus_yearly' | 'pro_monthly' | 'studio_monthly' | 'studio_yearly';

export interface PlanInfo {
  key: PlanKey;
  tier: Exclude<Tier, 'free'>;
  /** Amount in paise, matching the Edge Functions + docs. */
  amountPaise: number;
  days: number;
}

export const PLANS: ReadonlyArray<PlanInfo> = [
  { key: 'plus_monthly', tier: 'plus', amountPaise: 29900, days: 30 },
  { key: 'plus_yearly', tier: 'plus', amountPaise: 249900, days: 365 },
  { key: 'pro_monthly', tier: 'pro', amountPaise: 89900, days: 30 },
  { key: 'studio_monthly', tier: 'studio', amountPaise: 129900, days: 30 },
  { key: 'studio_yearly', tier: 'studio', amountPaise: 1199900, days: 365 },
];

export interface Entitlement {
  tier: Tier;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Trial length for local accounts / local-only mode (cloud trial is DB-set). */
export const TRIAL_DAYS = 3;

/**
 * The tier that actually applies right now: an active paid period wins,
 * then a live trial (Plus-equivalent), otherwise Free.
 */
export function effectiveTier(entitlement: Entitlement | null, nowMs: number = Date.now()): Tier {
  if (!entitlement) return 'free';
  if (
    entitlement.subscriptionStatus === 'active' &&
    entitlement.tier !== 'free' &&
    entitlement.currentPeriodEnd &&
    Date.parse(entitlement.currentPeriodEnd) > nowMs
  ) {
    return entitlement.tier;
  }
  if (entitlement.trialEndsAt && Date.parse(entitlement.trialEndsAt) > nowMs) {
    return 'plus';
  }
  return 'free';
}

/** Image-indexing limit per tier (docs/design-plan.md: Free 1,000; paid unlimited). */
export function imageLimit(tier: Tier): number {
  return tier === 'free' ? 1000 : Number.POSITIVE_INFINITY;
}

/** Cloud gallery storage quota per tier in bytes (matching 0008_storage_quotas.sql). */
export function storageQuotaBytes(tier: Tier): number {
  switch (tier) {
    case 'studio':
      return 150 * 1024 * 1024 * 1024; // 150 GB
    case 'pro':
      return 25 * 1024 * 1024 * 1024; // 25 GB
    case 'plus':
      return 5 * 1024 * 1024 * 1024; // 5 GB
    case 'free':
      return 0;
  }
}

/** Whether the current entitlement permits cloud gallery sharing (active paid OR live trial). */
export function canShareCloudGalleries(
  entitlement: Entitlement | null,
  nowMs: number = Date.now(),
): boolean {
  return effectiveTier(entitlement, nowMs) !== 'free';
}

/** Whether another image may be indexed under this tier (ad-copy Q: at the
 *  limit, search keeps working but new images do not index). */
export function canImportMore(tier: Tier, currentCount: number): boolean {
  return currentCount < imageLimit(tier);
}

/** Whole days of trial/paid access remaining, for badges and banners. */
export function daysRemaining(endsAt: string | null, nowMs: number = Date.now()): number | null {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((Date.parse(endsAt) - nowMs) / DAY_MS));
}

/** Synthetic entitlement for on-device accounts (trial lives in settings). */
export function localEntitlement(localTrialEndsAt: string | null): Entitlement {
  return {
    tier: 'free',
    subscriptionStatus: 'trialing',
    trialEndsAt: localTrialEndsAt,
    currentPeriodEnd: null,
  };
}

/** Read the signed-in user's entitlement row. Null when unavailable. */

export async function fetchEntitlement(userId: string): Promise<Entitlement | null> {
  try {
    const sb = await getSupabase();
    const { data, error } = await sb
      .from('profiles')
      .select('tier, subscription_status, trial_ends_at, current_period_end')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      tier: (data.tier as Tier | undefined) ?? 'free',
      subscriptionStatus: data.subscription_status ?? 'trialing',
      trialEndsAt: data.trial_ends_at ?? null,
      currentPeriodEnd: data.current_period_end ?? null,
    };
  } catch {
    return null;
  }
}

export type CheckoutOutcome = 'success' | 'cancelled' | 'failed' | 'not_configured';

interface RazorpayOrderResponse {
  order_id?: string;
  key_id?: string;
  amount?: number;
  currency?: string;
  error?: string;
}

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => {
    open: () => void;
    on: (event: string, handler: (response: { error_description?: string }) => void) => void;
  };
}

function loadRazorpayScript(): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout]');
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.dataset.razorpayCheckout = '';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('checkout script failed to load'));
    document.head.appendChild(script);
  });
}

/**
 * Run the Razorpay checkout for a plan: create order via the Edge Function,
 * open the hosted checkout, then verify the payment server-side. Resolves
 * with the outcome; never throws for user-facing failures.
 */
export async function startCheckout(planKey: PlanKey): Promise<CheckoutOutcome> {
  try {
    const sb = await getSupabase();
    const { data, error } = await sb.functions.invoke<RazorpayOrderResponse>(
      'create-payment-order',
      {
        body: { plan: planKey },
      },
    );
    if (error || !data?.order_id || !data?.key_id) {
      // Edge Functions answer 500 payments_not_configured until the owner
      // sets RAZORPAY_KEY_ID/SECRET — surface that distinctly.
      return 'not_configured';
    }
    await loadRazorpayScript();
    const Razorpay = (window as unknown as RazorpayWindow).Razorpay;
    if (!Razorpay) return 'failed';

    return await new Promise<CheckoutOutcome>((resolve) => {
      const checkout = new Razorpay({
        key: data.key_id,
        amount: data.amount,
        currency: data.currency ?? 'INR',
        order_id: data.order_id,
        name: 'SnapFind',
        description: planKey,
        theme: { color: '#6366f1' },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          const { data: verified, error: verifyError } = await sb.functions.invoke<{
            ok?: boolean;
          }>('verify-payment', {
            body: {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan: planKey,
            },
          });
          resolve(!verifyError && verified?.ok ? 'success' : 'failed');
        },
        modal: {
          ondismiss: () => resolve('cancelled'),
        },
      });
      checkout.open();
    });
  } catch {
    return 'failed';
  }
}
