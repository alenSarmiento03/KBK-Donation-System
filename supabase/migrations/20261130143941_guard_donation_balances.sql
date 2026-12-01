-- Lock the two source ledgers and reject changes that would over-distribute.
-- Old unclassified deliveries must be reconciled rather than guessed.
create or replace function public.kbk_guard_donation_balances()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  donations jsonb := '[]'::jsonb;
  deliveries jsonb := '[]'::jsonb;
  previous_deliveries jsonb := '[]'::jsonb;
  cash_received numeric := 0;
  cash_delivered numeric := 0;
  unknown_new integer := 0;
  unknown_old integer := 0;
begin
  if new.data_key not in ('kbk_donations', 'kbk_distributions') then return new; end if;
  if jsonb_typeof(new.data) <> 'array' then raise exception 'Donation and distribution data must be arrays.'; end if;
  perform pg_advisory_xact_lock(hashtext('kbk-community-balances'));
  if new.data_key = 'kbk_donations' then
    donations := new.data;
    select data into deliveries from public.kbk_app_data where data_key = 'kbk_distributions' for share;
  else
    deliveries := new.data;
    if tg_op = 'UPDATE' then previous_deliveries := old.data; end if;
    select data into donations from public.kbk_app_data where data_key = 'kbk_donations' for share;
  end if;
  donations := coalesce(donations, '[]'::jsonb);
  deliveries := coalesce(deliveries, '[]'::jsonb);
  previous_deliveries := coalesce(previous_deliveries, '[]'::jsonb);

  if new.data_key = 'kbk_distributions' then
    if exists (select 1 from jsonb_array_elements(deliveries) d
      where lower(coalesce(d->>'status','')) in ('distributed','completed')
      and (case when d->>'kind'='cash' and jsonb_typeof(d->'cashAmount')='number' then (d->>'cashAmount')::numeric <> round((d->>'cashAmount')::numeric, 2)
                when d->>'kind'='in-kind' and jsonb_typeof(d->'itemQuantity')='number' then (d->>'itemQuantity')::numeric <> round((d->>'itemQuantity')::numeric, 3)
                else false end)) then raise exception 'Cash supports two decimal places and items support three.'; end if;
    select count(*) into unknown_new from jsonb_array_elements(deliveries) d
    where lower(coalesce(d->>'status','')) in ('distributed','completed')
      and not (case when d->>'kind'='cash' and jsonb_typeof(d->'cashAmount')='number' then (d->>'cashAmount')::numeric > 0
                    when d->>'kind'='in-kind' and jsonb_typeof(d->'itemQuantity')='number' then (d->>'itemQuantity')::numeric > 0 and nullif(trim(d->>'itemName'),'') is not null and nullif(trim(d->>'itemUnit'),'') is not null
                    else false end);
    select count(*) into unknown_old from jsonb_array_elements(previous_deliveries) d
    where lower(coalesce(d->>'status','')) in ('distributed','completed')
      and not (case when d->>'kind'='cash' and jsonb_typeof(d->'cashAmount')='number' then (d->>'cashAmount')::numeric > 0
                    when d->>'kind'='in-kind' and jsonb_typeof(d->'itemQuantity')='number' then (d->>'itemQuantity')::numeric > 0 and nullif(trim(d->>'itemName'),'') is not null and nullif(trim(d->>'itemUnit'),'') is not null
                    else false end);
    if unknown_new > 0 and unknown_new >= unknown_old then raise exception 'Classify older delivered distributions before saving changes.'; end if;
  end if;

  select coalesce(sum(case when jsonb_typeof(d->'amount')='number' then greatest((d->>'amount')::numeric,0) else 0 end),0)
    into cash_received from jsonb_array_elements(donations) d
    where d->>'type'='cash' and lower(coalesce(d->>'status','')) in ('verified','allocated','distributed','completed');
  select coalesce(sum(case when jsonb_typeof(d->'cashAmount')='number' then greatest((d->>'cashAmount')::numeric,0) else 0 end),0)
    into cash_delivered from jsonb_array_elements(deliveries) d
    where d->>'kind'='cash' and lower(coalesce(d->>'status','')) in ('distributed','completed');
  if cash_delivered > cash_received then raise exception 'Cash distribution exceeds verified cash received.'; end if;

  if exists (
    with received as (
      select lower(trim(d->>'item')) as item, lower(trim(d->>'unit')) as unit,
        sum(case when jsonb_typeof(d->'quantity')='number' then greatest((d->>'quantity')::numeric,0) else 0 end) as quantity
      from jsonb_array_elements(donations) d where d->>'type'='in-kind'
        and lower(coalesce(d->>'status','')) in ('verified','allocated','distributed','completed')
        and nullif(trim(d->>'item'),'') is not null and nullif(trim(d->>'unit'),'') is not null
      group by 1,2
    ), sent as (
      select lower(trim(d->>'itemName')) as item, lower(trim(d->>'itemUnit')) as unit,
        sum(case when jsonb_typeof(d->'itemQuantity')='number' then greatest((d->>'itemQuantity')::numeric,0) else 0 end) as quantity
      from jsonb_array_elements(deliveries) d where d->>'kind'='in-kind'
        and lower(coalesce(d->>'status','')) in ('distributed','completed') group by 1,2
    )
    select 1 from sent left join received using (item,unit) where sent.quantity > coalesce(received.quantity,0)
  ) then raise exception 'Item distribution exceeds the verified quantity received.'; end if;
  return new;
end $$;
revoke all on function public.kbk_guard_donation_balances() from public, anon, authenticated;
drop trigger if exists kbk_guard_donation_balances on public.kbk_app_data;
create trigger kbk_guard_donation_balances before insert or update on public.kbk_app_data
for each row execute function public.kbk_guard_donation_balances();
