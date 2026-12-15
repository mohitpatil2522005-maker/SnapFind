-- 0005_billing.sql
-- Subscription billing columns for SnapFind profiles.
--
-- Model (docs/billing-plan.md): signup starts a 3-day trial
-- (trial_ends_at, set by the 0001 trigger). After the trial the user must
-- hold an active paid period (current_period_end in the future) or a fresh
-- trial to use the app. Payment providers write here only from Edge
-- Functions using the service role (create-payment-order / verify-payment);
-- clients can only read their own row (0002 RLS: owner select/update).
-- NOTE: profiles are updatable by owner, so tier columns are authoritative
-- only when written by the service role — the app must never trust a
-- client-written tier without the server-side verify step.

alter table public.profiles
  add column if not exists tier text not null default 'free',
  add column if not exists subscription_status text not null default 'trialing',
  add column if not exists current_period_end timestamptz,
  add column if not exists razorpay_customer_id text,
  add column if not exists last_payment_id text;

alter table public.profiles drop constraint if exists profiles_tier_check;
alter table public.profiles add constraint profiles_tier_check
  check (tier in ('free', 'plus', 'pro'));

alter table public.profiles drop constraint if exists profiles_subscription_status_check;
alter table public.profiles add constraint profiles_subscription_status_check
  check (subscription_status in ('trialing', 'active', 'expired', 'cancelled'));
