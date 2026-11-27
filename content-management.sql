-- Apply after supabase-setup.sql. Existing records and policies are preserved.
create table if not exists public.kbk_media (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.kbk_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  description text not null check (char_length(description) between 1 and 2000),
  date date not null,
  location text not null check (char_length(location) between 1 and 240),
  media_id uuid references public.kbk_media(id) on delete set null,
  status text not null default 'Draft' check (status in ('Draft','Published','Completed'))
);
create table if not exists public.kbk_home_content (
  id integer primary key check (id = 1),
  heading text not null check (char_length(heading) between 1 and 160),
  introduction text not null check (char_length(introduction) between 1 and 1000),
  announcement text not null default '' check (char_length(announcement) <= 1000),
  featured_event uuid references public.kbk_events(id) on delete set null,
  featured_media uuid references public.kbk_media(id) on delete set null
);
-- Home-page experience controls.  These ALTER statements also upgrade an
-- existing installation that already created kbk_home_content.
alter table public.kbk_home_content
  add column if not exists show_quick_actions boolean not null default true,
  add column if not exists show_how_it_works boolean not null default true,
  add column if not exists show_need_progress boolean not null default true,
  add column if not exists show_latest_update boolean not null default true,
  add column if not exists show_trust_section boolean not null default true,
  add column if not exists how_it_works_heading text not null default 'How it works' check (char_length(how_it_works_heading) between 1 and 120),
  add column if not exists how_it_works_intro text not null default 'Simple steps for giving help or requesting support through KBK.' check (char_length(how_it_works_intro) between 1 and 500),
  add column if not exists step_1_title text not null default 'Choose a need' check (char_length(step_1_title) between 1 and 100),
  add column if not exists step_1_copy text not null default 'Browse current needs or tell us how you would like to help.' check (char_length(step_1_copy) between 1 and 500),
  add column if not exists step_2_title text not null default 'Coordinate with KBK' check (char_length(step_2_title) between 1 and 100),
  add column if not exists step_2_copy text not null default 'Confirm the right item, amount, place, and safe hand-off.' check (char_length(step_2_copy) between 1 and 500),
  add column if not exists step_3_title text not null default 'See verified impact' check (char_length(step_3_title) between 1 and 100),
  add column if not exists step_3_copy text not null default 'Follow approved donations, projects, and community progress.' check (char_length(step_3_copy) between 1 and 500),
  add column if not exists quick_action_1_label text not null default 'Donate' check (char_length(quick_action_1_label) between 1 and 80),
  add column if not exists quick_action_1_copy text not null default 'Choose a way to give' check (char_length(quick_action_1_copy) between 1 and 160),
  add column if not exists quick_action_2_label text not null default 'Current needs' check (char_length(quick_action_2_label) between 1 and 80),
  add column if not exists quick_action_2_copy text not null default 'See what is needed now' check (char_length(quick_action_2_copy) between 1 and 160),
  add column if not exists quick_action_3_label text not null default 'Request assistance' check (char_length(quick_action_3_label) between 1 and 80),
  add column if not exists quick_action_3_copy text not null default 'Ask KBK for support' check (char_length(quick_action_3_copy) between 1 and 160),
  add column if not exists quick_action_4_label text not null default 'Transparency report' check (char_length(quick_action_4_label) between 1 and 80),
  add column if not exists quick_action_4_copy text not null default 'View verified records' check (char_length(quick_action_4_copy) between 1 and 160),
  add column if not exists trust_heading text not null default 'Built for trust' check (char_length(trust_heading) between 1 and 120),
  add column if not exists trust_1_title text not null default 'Verified records' check (char_length(trust_1_title) between 1 and 100),
  add column if not exists trust_1_copy text not null default 'Public totals reflect contributions reviewed by KBK.' check (char_length(trust_1_copy) between 1 and 500),
  add column if not exists trust_2_title text not null default 'Privacy protected' check (char_length(trust_2_title) between 1 and 100),
  add column if not exists trust_2_copy text not null default 'Personal contact details and recipient identities are never shown publicly.' check (char_length(trust_2_copy) between 1 and 500),
  add column if not exists trust_3_title text not null default 'Transparent reporting' check (char_length(trust_3_title) between 1 and 100),
  add column if not exists trust_3_copy text not null default 'See verified donations, allocations, expenses, and published documents.' check (char_length(trust_3_copy) between 1 and 500);
alter table public.kbk_media enable row level security;
alter table public.kbk_events enable row level security;
alter table public.kbk_home_content enable row level security;
-- Admin check reads the user's own profile under its existing RLS policy.
create or replace function public.kbk_is_content_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from public.kbk_profiles where user_id = (select auth.uid()) and active and role = 'admin');
$$;
revoke all on function public.kbk_is_content_admin() from public;
grant execute on function public.kbk_is_content_admin() to authenticated;
do $$ declare t text; begin
  foreach t in array array['kbk_media','kbk_events','kbk_home_content'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists content_admin on public.%I', t);
    execute format('create policy content_admin on public.%I for all to authenticated using (public.kbk_is_content_admin()) with check (public.kbk_is_content_admin())', t);
  end loop;
end $$;
drop policy if exists public_media on public.kbk_media;
create policy public_media on public.kbk_media for select to anon, authenticated using (approved);
drop policy if exists public_events on public.kbk_events;
create policy public_events on public.kbk_events for select to anon, authenticated using (status = 'Published');
drop policy if exists public_home on public.kbk_home_content;
create policy public_home on public.kbk_home_content for select to anon, authenticated using (true);
-- Private bucket: approved images may be downloaded; draft media stays private.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('kbk-media','KBK Media',false,31457280,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set file_size_limit = excluded.file_size_limit;
drop policy if exists media_admin on storage.objects;
create policy media_admin on storage.objects for all to authenticated
using (bucket_id = 'kbk-media' and public.kbk_is_content_admin())
with check (bucket_id = 'kbk-media' and public.kbk_is_content_admin());
drop policy if exists approved_media_download on storage.objects;
create policy approved_media_download on storage.objects for select to anon, authenticated
using (bucket_id = 'kbk-media' and exists(select 1 from public.kbk_media m where m.storage_path = name and m.approved));
notify pgrst, 'reload schema';
