-- 0008_storage_quotas.sql
-- Photographer Studio tier support and server-enforced storage quotas.
--
-- Adds to public.profiles:
--   storage_quota_bytes     maximum bytes of cloud gallery photos allowed
--   storage_used_bytes      running total maintained by trigger on photos
--   monthly_download_bytes  optional bandwidth accounting counter
--
-- Also extends profiles_tier_check to include 'studio' and protects the new
-- quota columns inside protect_billing_columns() so clients can never tamper
-- with quotas or usage counters directly via PostgREST.

alter table public.profiles
  add column if not exists storage_quota_bytes bigint not null default 5368709120,
  add column if not exists storage_used_bytes bigint not null default 0,
  add column if not exists monthly_download_bytes bigint not null default 0;

alter table public.profiles drop constraint if exists profiles_tier_check;
alter table public.profiles add constraint profiles_tier_check
  check (tier in ('free', 'plus', 'pro', 'studio'));

alter table public.profiles drop constraint if exists profiles_storage_used_nonneg;
alter table public.profiles add constraint profiles_storage_used_nonneg
  check (storage_used_bytes >= 0);

-- Backfill existing usage counts so existing accounts start with exact totals.
update public.profiles p
   set storage_used_bytes = coalesce((
     select sum(coalesce(ph.size_bytes, 0))
       from public.photos ph
       join public.galleries g on g.id = ph.gallery_id
      where g.owner_id = p.id
   ), 0);

-- ---------------------------------------------------------------------------
-- Protect billing & storage quota columns against client-side updates
-- ---------------------------------------------------------------------------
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
    new.storage_quota_bytes := old.storage_quota_bytes;
    new.storage_used_bytes := old.storage_used_bytes;
    new.monthly_download_bytes := old.monthly_download_bytes;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Server-side storage quota enforcement on photo insert/delete
-- ---------------------------------------------------------------------------
create or replace function public.enforce_photo_storage_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  gallery_owner uuid;
  delta bigint;
  current_used bigint;
  quota_limit bigint;
begin
  if tg_op = 'INSERT' then
    select owner_id into gallery_owner from public.galleries where id = new.gallery_id;
    if gallery_owner is null then
      return new;
    end if;
    delta := coalesce(new.size_bytes, 0);
    select storage_used_bytes, storage_quota_bytes
      into current_used, quota_limit
      from public.profiles
     where id = gallery_owner
     for update;

    if quota_limit > 0 and (current_used + delta) > quota_limit then
      raise exception 'storage_quota_exceeded'
        using errcode = 'P0001',
              hint = 'Account cloud gallery storage quota reached. Delete unused galleries or upgrade your plan.';
    end if;

    update public.profiles
       set storage_used_bytes = storage_used_bytes + delta
     where id = gallery_owner;
    return new;
  elsif tg_op = 'DELETE' then
    select owner_id into gallery_owner from public.galleries where id = old.gallery_id;
    if gallery_owner is not null then
      delta := coalesce(old.size_bytes, 0);
      update public.profiles
         set storage_used_bytes = greatest(0, storage_used_bytes - delta)
       where id = gallery_owner;
    end if;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists photos_enforce_storage_quota on public.photos;
create trigger photos_enforce_storage_quota
  after insert or delete on public.photos
  for each row execute function public.enforce_photo_storage_quota();
