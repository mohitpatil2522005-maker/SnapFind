-- 0001_init.sql
-- Core schema for SnapFind photo sharing (Supabase).
--
-- Tables:
--   public.profiles        one row per auth user (role, trial window)
--   public.galleries       shareable photo collections owned by a profile
--   public.photos          images inside a gallery (paths point into storage)
--   public.selections      lightweight visitor picks per photo
--   public.abuse_events    abuse / rate-limit reporting (service role only)

-- ---------------------------------------------------------------------------
-- Profiles — one row per auth.users row, created by the trigger at the bottom.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  email            text,
  display_name     text,
  role             text not null default 'photographer',
  trial_ends_at    timestamptz,
  trial_started_at timestamptz default now(),
  created_at       timestamptz default now()
);

-- ---------------------------------------------------------------------------
-- Galleries — shareable collections. `slug` is the public visitor URL key.
-- `updated_at` is maintained by the trigger in 0004_triggers.sql.
-- ---------------------------------------------------------------------------
create table if not exists public.galleries (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  title       text not null,
  slug        text not null unique,
  description text,
  expires_at  timestamptz,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Photos — media items within a gallery. storage_path / thumb_path point into
-- the `gallery-photos` / `gallery-thumbs` buckets (see 0003_storage.sql).
-- ---------------------------------------------------------------------------
create table if not exists public.photos (
  id           uuid primary key default gen_random_uuid(),
  gallery_id   uuid not null references public.galleries (id) on delete cascade,
  storage_path text not null,
  thumb_path   text,
  filename     text,
  width        int,
  height       int,
  size_bytes   bigint,
  mime         text,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Selections — visitor picks. `visitor_fingerprint` identifies a visitor
-- without an account; `ip` is captured at insert for abuse correlation.
-- ---------------------------------------------------------------------------
create table if not exists public.selections (
  id                  uuid primary key default gen_random_uuid(),
  gallery_id          uuid not null references public.galleries (id) on delete cascade,
  photo_id            uuid not null references public.photos (id) on delete cascade,
  visitor_fingerprint text not null,
  ip                  inet,
  created_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Abuse events — never exposed to clients (see 0002_rls.sql).
-- ---------------------------------------------------------------------------
create table if not exists public.abuse_events (
  id          uuid primary key default gen_random_uuid(),
  ip          inet,
  fingerprint text,
  user_id     uuid references public.profiles (id) on delete set null,
  reason      text not null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index if not exists galleries_owner_id_idx
  on public.galleries (owner_id);

-- slug already has a unique constraint (which creates its own index); this
-- index is kept explicitly for query planners that scan by slug.
create index if not exists galleries_slug_idx
  on public.galleries (slug);

create index if not exists photos_gallery_id_idx
  on public.photos (gallery_id);

create index if not exists selections_gallery_id_idx
  on public.selections (gallery_id);

create index if not exists selections_visitor_fingerprint_idx
  on public.selections (visitor_fingerprint);

create index if not exists abuse_events_ip_idx
  on public.abuse_events (ip);

create index if not exists abuse_events_fingerprint_idx
  on public.abuse_events (fingerprint);

-- ---------------------------------------------------------------------------
-- New-user trigger: create a profiles row on auth.users insert and grant a
-- 3-day trial immediately.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role, trial_ends_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)),
    'photographer',
    now() + interval '3 days'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
