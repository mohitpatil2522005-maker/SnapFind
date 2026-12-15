-- 0006_entitlement_integrity.sql
-- Subscription columns on public.profiles may only be written by the
-- service role (the verify-payment Edge Function). 0002_rls.sql lets owners
-- UPDATE their own row (needed for mutable profile fields), which would
-- otherwise let any signed-in client set tier='pro' directly — the app
-- reads these columns as entitlement truth (src/lib/billing.ts).
--
-- This trigger silently preserves the billing columns on any update that
-- does not come in with the service_role. Client updates to other columns
-- keep working; forged tier changes are dropped, not raised, so a hostile
-- or buggy client cannot distinguish the guard from a no-op.

create or replace function public.protect_billing_columns()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    new.tier := old.tier;
    new.subscription_status := old.subscription_status;
    new.current_period_end := old.current_period_end;
    new.razorpay_customer_id := old.razorpay_customer_id;
    new.last_payment_id := old.last_payment_id;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_billing_columns on public.profiles;
create trigger profiles_protect_billing_columns
  before update on public.profiles
  for each row execute function public.protect_billing_columns();
