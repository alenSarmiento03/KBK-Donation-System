-- Ownership is set only by the trusted public submission endpoint after it
-- validates a signed-in user. Existing anonymous requests remain unlinked.
alter table public.kbk_assistance_requests add column owner_user_id uuid references auth.users(id) on delete set null;
create index kbk_assistance_requests_owner_idx on public.kbk_assistance_requests(owner_user_id) where owner_user_id is not null;
-- A pickup code points to one already-planned distribution; it contains no
-- names or amounts. Only trusted server functions can access this table.
create table public.kbk_pickup_claims (
  id uuid primary key default gen_random_uuid(),
  request_id bigint not null references public.kbk_assistance_requests(id) on delete restrict,
  distribution_id bigint not null,
  distribution_snapshot jsonb not null check (jsonb_typeof(distribution_snapshot) = 'object'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'ready' check (status in ('ready','claimed','cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  claimed_by uuid references auth.users(id),
  unique (request_id),
  unique (distribution_id),
  check ((status = 'claimed') = (claimed_at is not null and claimed_by is not null))
);
alter table public.kbk_pickup_claims enable row level security;
revoke all on public.kbk_pickup_claims from public, anon, authenticated;
grant select, insert, update on public.kbk_pickup_claims to service_role;

-- Issuance links an approved request to a single specifically identified
-- planned delivery. Creating a code never deducts inventory or funds.
create function public.kbk_prepare_pickup(p_claim_id uuid, p_request_id bigint, p_distribution_id bigint, p_token_hash text, p_expires_at timestamptz, p_admin_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  request_status text;
  deliveries jsonb;
  selected jsonb;
  matches integer;
  result_id uuid;
begin
  if p_claim_id is null or p_admin_id is null or p_request_id is null or p_distribution_id is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '30 days' then raise exception 'Invalid pickup details.'; end if;
  if not exists (select 1 from public.kbk_profiles where user_id = p_admin_id and role = 'admin' and active) then raise exception 'Administrator access required.'; end if;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.kbk_app_data'::regclass and tgname = 'kbk_guard_donation_balances' and tgenabled <> 'D' and not tgisinternal) then raise exception 'Balance protection is not installed.'; end if;
  select status into request_status from public.kbk_assistance_requests where id = p_request_id for share;
  if request_status is distinct from 'Approved' then raise exception 'Request is not approved.'; end if;
  select data into deliveries from public.kbk_app_data where data_key = 'kbk_distributions' for share;
  if deliveries is null or jsonb_typeof(deliveries) <> 'array' then raise exception 'Distribution ledger unavailable.'; end if;
  select count(*), min(d.value::text)::jsonb into matches, selected from jsonb_array_elements(deliveries) d(value) where d.value->>'id' = p_distribution_id::text;
  if matches <> 1 or lower(coalesce(selected->>'status','')) <> 'planned' then raise exception 'Planned distribution unavailable.'; end if;
  if selected->>'assistanceRequestId' is distinct from p_request_id::text then raise exception 'Distribution is not linked to this request.'; end if;
  if not ((selected->>'kind' = 'cash' and jsonb_typeof(selected->'cashAmount') = 'number' and (selected->>'cashAmount')::numeric > 0)
       or (selected->>'kind' = 'in-kind' and jsonb_typeof(selected->'itemQuantity') = 'number' and (selected->>'itemQuantity')::numeric > 0 and nullif(trim(selected->>'itemName'),'') is not null and nullif(trim(selected->>'itemUnit'),'') is not null)) then raise exception 'Choose a specific item or cash amount.'; end if;
  insert into public.kbk_pickup_claims (id, request_id, distribution_id, distribution_snapshot, token_hash, expires_at) values (p_claim_id, p_request_id, p_distribution_id, selected, p_token_hash, p_expires_at) returning id into result_id;
  return result_id;
end $$;
revoke all on function public.kbk_prepare_pickup(uuid, bigint, bigint, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.kbk_prepare_pickup(uuid, bigint, bigint, text, timestamptz, uuid) to service_role;

-- The calling Edge Function must authenticate an active administrator first.
-- The ledger update and token consumption occur in the same transaction.
create function public.kbk_confirm_pickup(p_token_hash text, p_admin_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  claim public.kbk_pickup_claims%rowtype;
  deliveries jsonb;
  chosen jsonb;
  matches integer;
  request_status text;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or p_admin_id is null then raise exception 'Invalid pickup.'; end if;
  if not exists (select 1 from public.kbk_profiles where user_id = p_admin_id and role = 'admin' and active) then
    raise exception 'Administrator access required.';
  end if;
  -- Without the guard, a ledger update could overdraw stock or cash.
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.kbk_app_data'::regclass and tgname = 'kbk_guard_donation_balances' and tgenabled <> 'D' and not tgisinternal) then
    raise exception 'Balance protection is not installed.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('kbk-community-balances'));
  select * into claim from public.kbk_pickup_claims where token_hash = p_token_hash for update;
  if not found or claim.status <> 'ready' or claim.expires_at <= now() then raise exception 'Pickup code is unavailable or expired.'; end if;
  select status into request_status from public.kbk_assistance_requests where id = claim.request_id for share;
  if request_status is distinct from 'Approved' then raise exception 'Request is not approved.'; end if;
  select data into deliveries from public.kbk_app_data where data_key = 'kbk_distributions' for update;
  if deliveries is null or jsonb_typeof(deliveries) <> 'array' then raise exception 'Distribution ledger unavailable.'; end if;
  select count(*), min(d.value::text)::jsonb into matches, chosen
    from jsonb_array_elements(deliveries) d(value) where d.value->>'id' = claim.distribution_id::text;
  if matches <> 1 or lower(coalesce(chosen->>'status','')) <> 'planned' then raise exception 'Planned distribution unavailable.'; end if;
  if chosen->>'assistanceRequestId' is distinct from claim.request_id::text then raise exception 'Distribution is not linked to this request.'; end if;
  if chosen is distinct from claim.distribution_snapshot then raise exception 'Distribution changed after the pickup code was issued.'; end if;
  if not ((chosen->>'kind' = 'cash' and jsonb_typeof(chosen->'cashAmount') = 'number' and (chosen->>'cashAmount')::numeric > 0)
       or (chosen->>'kind' = 'in-kind' and jsonb_typeof(chosen->'itemQuantity') = 'number' and (chosen->>'itemQuantity')::numeric > 0 and nullif(trim(chosen->>'itemName'),'') is not null and nullif(trim(chosen->>'itemUnit'),'') is not null)) then
    raise exception 'Distribution must identify the cash or specific item and quantity.';
  end if;
  select jsonb_agg(case when value->>'id' = claim.distribution_id::text then value || jsonb_build_object('status','Distributed','confirmed',true) else value end order by ord)
    into deliveries from jsonb_array_elements(deliveries) with ordinality as d(value,ord);
  update public.kbk_app_data set data = deliveries where data_key = 'kbk_distributions';
  update public.kbk_pickup_claims set status = 'claimed', claimed_at = now(), claimed_by = p_admin_id where id = claim.id;
end $$;
revoke all on function public.kbk_confirm_pickup(text, uuid) from public, anon, authenticated;
grant execute on function public.kbk_confirm_pickup(text, uuid) to service_role;
