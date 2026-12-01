-- DRAFT ONLY: not part of the migration chain and not ready for deployment.
-- Apply to a disposable local Supabase instance after the
-- upload, cleanup and admin workflows have been completed and tested.
create table if not exists public.kbk_identity_verifications (
    request_id bigint primary key references public.kbk_assistance_requests(id) on delete restrict,
    id_image_path text not null unique,
    selfie_image_path text not null unique,
    comparison_status text not null default 'unavailable'
        check (comparison_status in ('unavailable', 'compared', 'no_single_face')),
    similarity double precision check (similarity between 0 and 1),
    review_decision text check (review_decision in ('verified', 'needs_follow_up', 'not_verified')),
    review_reason text check (review_reason is null or char_length(review_reason) between 1 and 1000),
    reviewed_at timestamptz,
    reviewed_by uuid references auth.users(id),
    images_deleted_at timestamptz,
    created_at timestamptz not null default now(),
    constraint comparison_score_consistent check (
        (comparison_status = 'compared' and similarity is not null)
        or (comparison_status <> 'compared' and similarity is null)
    ),
    constraint review_consistent check (
        (review_decision is null and review_reason is null and reviewed_at is null and reviewed_by is null)
        or (review_decision is not null and review_reason is not null and reviewed_at is not null and reviewed_by is not null)
    )
);

alter table public.kbk_identity_verifications enable row level security;
revoke all on public.kbk_identity_verifications from public, anon, authenticated;
grant select on public.kbk_identity_verifications to authenticated;

create policy "Active admins can read identity verifications"
    on public.kbk_identity_verifications for select to authenticated
    using (exists (select 1 from public.kbk_profiles p
        where p.user_id = (select auth.uid()) and p.active and p.role = 'admin'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kbk-identity-private', 'kbk-identity-private', false, 5000000,
    array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Active admins can read identity images"
    on storage.objects for select to authenticated
    using (bucket_id = 'kbk-identity-private' and exists (
        select 1 from public.kbk_profiles p
        where p.user_id = (select auth.uid()) and p.active and p.role = 'admin'
    ));

-- Preserve requests with identity files until a trusted cleanup worker has
-- deleted both objects through the Storage API and removed the linking row.
-- This also prevents one such request from breaking the existing inbox job.
create or replace function public.kbk_purge_expired_inbox()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from public.kbk_assistance_requests r
    where r.submitted_at < now() - interval '180 days'
      and not exists (select 1 from public.kbk_identity_verifications v where v.request_id = r.id);
    delete from public.kbk_public_feedback_messages
    where submitted_at < now() - interval '180 days';
    delete from public.kbk_submission_rate_limits
    where window_started_at < now() - interval '2 days';
end;
$$;
revoke all on function public.kbk_purge_expired_inbox() from public, anon, authenticated;

-- No anonymous upload or direct authenticated update/delete policy is added.
-- A future trusted server must authenticate reviewers, validate uploads and
-- delete both files via the Storage API 180 days after review. Deleting the
-- SQL row alone must never be treated as deletion of storage objects.
