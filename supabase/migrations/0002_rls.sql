-- 0002_rls.sql
-- Row Level Security for the photo-sharing schema.
--
-- Policy model:
--   profiles       owner-only select/update
--   galleries      owner CRUD; anon+authenticated read of active, unexpired
--                  galleries (public viewer)
--   photos         owner CRUD via gallery ownership; anon+authenticated read
--                  of photos in active galleries
--   selections     anon+authenticated insert for active galleries; owners read
--                  selections for their own galleries
--   abuse_events   no client policies — service role only

alter table public.profiles enable row level security;
alter table public.galleries enable row level security;
alter table public.photos enable row level security;
alter table public.selections enable row level security;
alter table public.abuse_events enable row level security;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create policy "Profiles are viewable by owner"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

create policy "Profiles are updatable by owner"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- Galleries
-- ---------------------------------------------------------------------------
create policy "Owners manage galleries"
  on public.galleries for all
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "Anyone can view active galleries"
  on public.galleries for select
  to anon, authenticated
  using (is_active = true and (expires_at is null or expires_at > now()));

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------
create policy "Owners manage photos"
  on public.photos for all
  to authenticated
  using (exists (
    select 1 from public.galleries g
    where g.id = photos.gallery_id and g.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.galleries g
    where g.id = photos.gallery_id and g.owner_id = auth.uid()
  ));

create policy "Anyone can view photos of active galleries"
  on public.photos for select
  to anon, authenticated
  using (exists (
    select 1 from public.galleries g
    where g.id = photos.gallery_id
      and g.is_active = true
      and (g.expires_at is null or g.expires_at > now())
  ));

-- ---------------------------------------------------------------------------
-- Selections
-- ---------------------------------------------------------------------------
create policy "Visitors can record selections for active galleries"
  on public.selections for insert
  to anon, authenticated
  with check (exists (
    select 1 from public.galleries g
    where g.id = selections.gallery_id
      and g.is_active = true
      and (g.expires_at is null or g.expires_at > now())
  ));

create policy "Owners can view selections for their galleries"
  on public.selections for select
  to authenticated
  using (exists (
    select 1 from public.galleries g
    where g.id = selections.gallery_id and g.owner_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- Abuse events — intentionally no policies.
-- anon/authenticated clients can neither read nor write; only the service
-- role (which bypasses RLS) can manage this table.
-- ---------------------------------------------------------------------------
