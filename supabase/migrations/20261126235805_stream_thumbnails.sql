alter table public.live_sessions
add column if not exists thumbnail_url text;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'stream-thumbnails',
  'stream-thumbnails',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view stream thumbnails" on storage.objects;
create policy "Public can view stream thumbnails"
on storage.objects
for select
to public
using (bucket_id = 'stream-thumbnails');

drop policy if exists "Creators can upload stream thumbnails" on storage.objects;
create policy "Creators can upload stream thumbnails"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'stream-thumbnails'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Creators can update own stream thumbnails" on storage.objects;
create policy "Creators can update own stream thumbnails"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'stream-thumbnails'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'stream-thumbnails'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Creators can delete own stream thumbnails" on storage.objects;
create policy "Creators can delete own stream thumbnails"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'stream-thumbnails'
  and (storage.foldername(name))[1] = auth.uid()::text
);