-- 0004_triggers.sql
-- Maintain galleries.updated_at when photos change.
-- (galleries.updated_at itself is created in 0001_init.sql.)
--
-- Currently touches on insert only, per the photo-sharing spec. If the app
-- later replaces/deletes photos, extend this trigger with BEFORE/AFTER
-- UPDATE and DELETE branches or separate triggers.

create or replace function public.touch_gallery_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.galleries
     set updated_at = now()
   where id = new.gallery_id;

  return new;
end;
$$;

drop trigger if exists photos_touch_gallery_updated_at on public.photos;
create trigger photos_touch_gallery_updated_at
  after insert on public.photos
  for each row execute function public.touch_gallery_updated_at();
