-- 0003_storage.sql
-- Storage buckets and object-level policies for gallery media.
--
-- Buckets (both public-read):
--   gallery-photos   original / full-size photos
--   gallery-thumbs   thumbnails
--
-- Object ownership lives on storage.objects.owner (= auth.uid()), which is
-- set automatically at upload time, so the profile that owns a gallery also
-- owns its objects.
--
-- NOTE on bucket-level config: `public = true` on the bucket enables public
-- object access; the policies below add object-level control (public read,
-- authenticated owner write). Bucket-level RLS for storage.buckets is managed
-- by Supabase itself and is not altered here.

insert into storage.buckets (id, name, public)
values
  ('gallery-photos', 'gallery-photos', true),
  ('gallery-thumbs', 'gallery-thumbs', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Read — anyone (public buckets)
-- ---------------------------------------------------------------------------
drop policy if exists "Public read gallery photos" on storage.objects;
create policy "Public read gallery photos"
  on storage.objects for select
  to public
  using (bucket_id = 'gallery-photos');

drop policy if exists "Public read gallery thumbs" on storage.objects;
create policy "Public read gallery thumbs"
  on storage.objects for select
  to public
  using (bucket_id = 'gallery-thumbs');

-- ---------------------------------------------------------------------------
-- Write — authenticated owner only, per bucket
-- ---------------------------------------------------------------------------
drop policy if exists "Owners upload gallery photos" on storage.objects;
create policy "Owners upload gallery photos"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'gallery-photos' and owner = auth.uid());

drop policy if exists "Owners upload gallery thumbs" on storage.objects;
create policy "Owners upload gallery thumbs"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'gallery-thumbs' and owner = auth.uid());

drop policy if exists "Owners update gallery photos" on storage.objects;
create policy "Owners update gallery photos"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'gallery-photos' and owner = auth.uid())
  with check (bucket_id = 'gallery-photos' and owner = auth.uid());

drop policy if exists "Owners update gallery thumbs" on storage.objects;
create policy "Owners update gallery thumbs"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'gallery-thumbs' and owner = auth.uid())
  with check (bucket_id = 'gallery-thumbs' and owner = auth.uid());

drop policy if exists "Owners delete gallery photos" on storage.objects;
create policy "Owners delete gallery photos"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'gallery-photos' and owner = auth.uid());

drop policy if exists "Owners delete gallery thumbs" on storage.objects;
create policy "Owners delete gallery thumbs"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'gallery-thumbs' and owner = auth.uid());
