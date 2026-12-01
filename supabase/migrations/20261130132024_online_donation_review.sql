-- Schema for online donation review. Uploads and review transitions are
-- performed by trusted server functions, never by direct public table writes.
create table public.kbk_online_donation_submissions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id),
    donor_name text not null check (length(trim(donor_name)) between 1 and 120),
    donation_type text not null check (donation_type in ('cash', 'in-kind')),
    amount numeric(14,2),
    item_description text,
    status text not null default 'uploading' check (status in ('uploading', 'pending', 'reviewing', 'rejected', 'completed')),
    identity_review text not null default 'pending' check (identity_review in ('pending', 'approved', 'rejected')),
    payment_review text not null default 'pending' check (payment_review in ('pending', 'approved', 'not_applicable', 'rejected')),
    reviewed_at timestamptz,
    reviewed_by uuid references auth.users(id),
    consented_at timestamptz not null,
    private_files_deleted_at timestamptz,
    created_at timestamptz not null default now(),
    constraint online_donation_value check (
      (donation_type = 'cash' and amount > 0 and item_description is null)
      or (donation_type = 'in-kind' and amount is null and item_description is not null and length(trim(item_description)) between 1 and 500)
    ),
    constraint completed_review_required check (
      status <> 'completed' or (identity_review = 'approved' and payment_review in ('approved', 'not_applicable') and reviewed_at is not null and reviewed_by is not null)
    ),
    constraint payment_type_consistent check (
      (donation_type = 'cash' and payment_review <> 'not_applicable')
      or (donation_type = 'in-kind' and payment_review <> 'approved')
    )
);

create index kbk_online_donation_owner_idx on public.kbk_online_donation_submissions (user_id, created_at desc);
create index kbk_online_donation_review_idx on public.kbk_online_donation_submissions (status, created_at);
alter table public.kbk_online_donation_submissions enable row level security;
revoke all on public.kbk_online_donation_submissions from public, anon, authenticated;
grant select on public.kbk_online_donation_submissions to authenticated;
grant select, insert, update, delete on public.kbk_online_donation_submissions to service_role;

create policy "Donors read their submissions" on public.kbk_online_donation_submissions
    for select to authenticated using (user_id = (select auth.uid()));
create policy "Active admins read online submissions" on public.kbk_online_donation_submissions
    for select to authenticated using (exists (
      select 1 from public.kbk_profiles p
      where p.user_id = (select auth.uid()) and p.active and p.role = 'admin'
    ));

create table public.kbk_online_donation_limits (
    user_id uuid primary key references auth.users(id) on delete cascade,
    window_started_at timestamptz not null,
    attempts integer not null check (attempts > 0)
);
alter table public.kbk_online_donation_limits enable row level security;
revoke all on public.kbk_online_donation_limits from public, anon, authenticated;
grant select, insert, update on public.kbk_online_donation_limits to service_role;

create function public.kbk_consume_online_donation_limit(p_user_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_window timestamptz; v_attempts integer;
begin
  if p_user_id is null then return false; end if;
  v_window := date_trunc('hour', now());
  insert into public.kbk_online_donation_limits (user_id, window_started_at, attempts)
  values (p_user_id, v_window, 1)
  on conflict (user_id) do update set
    attempts = case when public.kbk_online_donation_limits.window_started_at = excluded.window_started_at
      then public.kbk_online_donation_limits.attempts + 1 else 1 end,
    window_started_at = excluded.window_started_at
  returning attempts into v_attempts;
  return v_attempts <= 5;
end $$;
revoke all on function public.kbk_consume_online_donation_limit(uuid) from public, anon, authenticated;
grant execute on function public.kbk_consume_online_donation_limit(uuid) to service_role;

-- Paths are server-only; they are never included in donor or public responses.
create table public.kbk_online_donation_private_files (
    submission_id uuid not null references public.kbk_online_donation_submissions(id) on delete restrict,
    kind text not null check (kind in ('id', 'selfie', 'proof')),
    storage_path text not null unique,
    deleted_at timestamptz,
    primary key (submission_id, kind)
);
alter table public.kbk_online_donation_private_files enable row level security;
revoke all on public.kbk_online_donation_private_files from public, anon, authenticated;
grant select, insert, update, delete on public.kbk_online_donation_private_files to service_role;

-- No client storage policies: access must go through authenticated server
-- functions that validate ownership or active administrator status. The
-- cleanup worker must delete actual storage objects using the Storage API.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kbk-donor-review-private', 'kbk-donor-review-private', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
