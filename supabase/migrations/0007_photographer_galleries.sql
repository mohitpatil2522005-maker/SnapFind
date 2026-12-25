-- 0007_photographer_galleries.sql
-- Photographer-ready gallery schema upgrades, private storage buckets,
-- and persistent select/unselect support for client proofing.
--
-- Adds to public.galleries:
--   studio_name       optional studio/photographer branding header
--   custom_message    optional welcome note shown to the client
--   password_hash     optional SHA-256(salt || pin) hex digest (null = open)
--   password_salt     random per-gallery salt for client PIN hashing
--   download_allowed  whether clients may download originals / ZIP
--   selection_enabled whether clients may select/unselect photos
--   selection_limit   optional max number of photos a client may select
--   watermark_enabled show subtle studio watermark on previews
--   cover_photo_id    optional chosen cover photo UUID
--
-- Adds to public.photos:
--   sort_order        manual ordering within a gallery
--   chapter_name      optional chapter/section label (e.g. Haldi, Reception)
--   exif_camera       optional non-GPS camera metadata (camera, lens, ISO, ...)
--   checksum_sha256   optional SHA-256 digest for duplicate detection
--
-- Adds to public.selections:
--   client_name       optional client-entered name
--   is_selected       true = selected, false = unselected (persistent toggle)
--   updated_at        last toggle timestamp
--   unique (gallery_id, photo_id, visitor_fingerprint) for clean upserts

-- ---------------------------------------------------------------------------
-- Galleries columns
-- ---------------------------------------------------------------------------
alter table public.galleries
  add column if not exists studio_name text,
  add column if not exists custom_message text,
  add column if not exists password_hash text,
  add column if not exists password_salt text,
  add column if not exists download_allowed boolean not null default true,
  add column if not exists selection_enabled boolean not null default true,
  add column if not exists selection_limit int,
  add column if not exists watermark_enabled boolean not null default false,
  add column if not exists cover_photo_id uuid;

alter table public.galleries drop constraint if exists galleries_selection_limit_check;
alter table public.galleries add constraint galleries_selection_limit_check
  check (selection_limit is null or selection_limit > 0);

-- ---------------------------------------------------------------------------
-- Photos columns
-- ---------------------------------------------------------------------------
alter table public.photos
  add column if not exists sort_order int not null default 0,
  add column if not exists chapter_name text,
  add column if not exists exif_camera jsonb,
  add column if not exists checksum_sha256 text;

create index if not exists photos_gallery_chapter_idx
  on public.photos (gallery_id, chapter_name);

-- ---------------------------------------------------------------------------
-- Selections columns & deduplication index
-- ---------------------------------------------------------------------------
alter table public.selections
  add column if not exists client_name text,
  add column if not exists is_selected boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

-- Deduplicate any existing selections rows before creating the unique index so
-- applying this migration to an existing project never fails.
delete from public.selections a
using public.selections b
where a.ctid < b.ctid
  and a.gallery_id = b.gallery_id
  and a.photo_id = b.photo_id
  and a.visitor_fingerprint = b.visitor_fingerprint;

create unique index if not exists selections_unique_visitor_photo_idx
  on public.selections (gallery_id, photo_id, visitor_fingerprint);

-- ---------------------------------------------------------------------------
-- Touch gallery updated_at on INSERT, UPDATE, and DELETE of photos
-- ---------------------------------------------------------------------------
create or replace function public.touch_gallery_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_gallery_id uuid;
begin
  target_gallery_id := coalesce(new.gallery_id, old.gallery_id);
  if target_gallery_id is not null then
    update public.galleries
       set updated_at = now()
     where id = target_gallery_id;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists photos_touch_gallery_updated_at on public.photos;
create trigger photos_touch_gallery_updated_at
  after insert or update or delete on public.photos
  for each row execute function public.touch_gallery_updated_at();

-- ---------------------------------------------------------------------------
-- Private Storage Buckets (fix: permanent public URLs never expired)
--
-- Clients access gallery photos exclusively via the `gallery-asset` Edge
-- Function, which checks is_active, expires_at, optional PIN token, and
-- download_allowed before issuing a short-lived signed URL.
-- ---------------------------------------------------------------------------
update storage.buckets
   set public = false
 where id in ('gallery-photos', 'gallery-thumbs');

drop policy if exists "Public read gallery photos" on storage.objects;
drop policy if exists "Public read gallery thumbs" on storage.objects;

drop policy if exists "Owners read gallery photos" on storage.objects;
create policy "Owners read gallery photos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'gallery-photos' and owner = auth.uid());

drop policy if exists "Owners read gallery thumbs" on storage.objects;
create policy "Owners read gallery thumbs"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'gallery-thumbs' and owner = auth.uid());

-- ---------------------------------------------------------------------------
-- Tighten anon RLS on password-protected galleries
--
-- Open, active galleries remain readable directly if needed, while
-- password-protected galleries and expired galleries are never exposed to
-- anonymous PostgREST queries; they are served by Edge Functions.
-- ---------------------------------------------------------------------------
drop policy if exists "Anyone can view active galleries" on public.galleries;
create policy "Anyone can view active galleries"
  on public.galleries for select
  to anon, authenticated
  using (
    is_active = true
    and (expires_at is null or expires_at > now())
    and password_hash is null
  );

drop policy if exists "Anyone can view photos of active galleries" on public.photos;
create policy "Anyone can view photos of active galleries"
  on public.photos for select
  to anon, authenticated
  using (exists (
    select 1 from public.galleries g
    where g.id = photos.gallery_id
      and g.is_active = true
      and (g.expires_at is null or g.expires_at > now())
      and g.password_hash is null
  ));
