alter table public.profiles
  add column if not exists username text,
  add column if not exists bio text,
  add column if not exists avatar_url text,
  add column if not exists cover_url text,
  add column if not exists instagram_url text,
  add column if not exists tiktok_url text,
  add column if not exists youtube_url text;

create unique index if not exists profiles_username_unique
on public.profiles (lower(username))
where username is not null and btrim(username) <> '';

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'profile-media',
  'profile-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view profile media" on storage.objects;
create policy "Public can view profile media"
on storage.objects for select
to public
using (bucket_id = 'profile-media');

drop policy if exists "Users can upload own profile media" on storage.objects;
create policy "Users can upload own profile media"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'profile-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users can update own profile media" on storage.objects;
create policy "Users can update own profile media"
on storage.objects for update
to authenticated
using (
  bucket_id = 'profile-media'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'profile-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users can delete own profile media" on storage.objects;
create policy "Users can delete own profile media"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'profile-media'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create or replace function public.update_my_entstream_profile(
  p_full_name text,
  p_username text,
  p_phone text,
  p_bio text,
  p_avatar_url text,
  p_cover_url text,
  p_instagram_url text,
  p_tiktok_url text,
  p_youtube_url text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_username text := lower(trim(coalesce(p_username, '')));
begin
  if current_user_id is null then
    raise exception 'You must be signed in to update your profile.';
  end if;

  if length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Your full name must contain at least 2 characters.';
  end if;

  if clean_username !~ '^[a-z0-9_.]{3,30}$' then
    raise exception 'Username must be 3–30 characters and use only letters, numbers, dots or underscores.';
  end if;

  if length(coalesce(p_bio, '')) > 160 then
    raise exception 'Your bio cannot exceed 160 characters.';
  end if;

  if exists (
    select 1
    from public.profiles
    where lower(username) = clean_username
      and id <> current_user_id
  ) then
    raise exception 'That username is already taken.';
  end if;

  update public.profiles
  set
    full_name = trim(p_full_name),
    username = clean_username,
    phone = nullif(trim(coalesce(p_phone, '')), ''),
    bio = nullif(trim(coalesce(p_bio, '')), ''),
    avatar_url = p_avatar_url,
    cover_url = p_cover_url,
    instagram_url = nullif(trim(coalesce(p_instagram_url, '')), ''),
    tiktok_url = nullif(trim(coalesce(p_tiktok_url, '')), ''),
    youtube_url = nullif(trim(coalesce(p_youtube_url, '')), '')
  where id = current_user_id;

  if not found then
    raise exception 'Your profile record could not be found.';
  end if;
end;
$$;

revoke all on function public.update_my_entstream_profile(
  text, text, text, text, text, text, text, text, text
) from public;

grant execute on function public.update_my_entstream_profile(
  text, text, text, text, text, text, text, text, text
) to authenticated;
