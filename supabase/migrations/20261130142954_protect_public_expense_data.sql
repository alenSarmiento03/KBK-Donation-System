create or replace function public.kbk_public_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    donations jsonb;
    projects jsonb;
    beneficiaries jsonb;
    distributions jsonb;
    inventory jsonb;
    public_donor_count integer;
    public_beneficiary_count integer;
begin
    select data into donations from public.kbk_app_data where data_key = 'kbk_donations';
    select data into projects from public.kbk_app_data where data_key = 'kbk_projects';
    select data into beneficiaries from public.kbk_app_data where data_key = 'kbk_beneficiaries';
    select data into distributions from public.kbk_app_data where data_key = 'kbk_distributions';
    select data into inventory from public.kbk_app_data where data_key = 'kbk_inventory';

    select count(distinct lower(trim(d ->> 'donor'))) into public_donor_count
    from jsonb_array_elements(coalesce(donations, '[]'::jsonb)) d
    where lower(coalesce(d ->> 'status', '')) in ('verified', 'allocated', 'distributed', 'completed')
      and nullif(trim(coalesce(d ->> 'donor', '')), '') is not null;

    with helped_beneficiaries as (
        select b ->> 'id' as beneficiary_id
        from jsonb_array_elements(coalesce(beneficiaries, '[]'::jsonb)) b
        where jsonb_array_length(coalesce(b -> 'assistance', '[]'::jsonb)) > 0
        union
        select d ->> 'beneficiaryId' as beneficiary_id
        from jsonb_array_elements(coalesce(distributions, '[]'::jsonb)) d
        where lower(coalesce(d ->> 'status', '')) in ('distributed', 'completed')
          and nullif(d ->> 'beneficiaryId', '') is not null
    )
    select count(*) into public_beneficiary_count
    from helped_beneficiaries
    where nullif(beneficiary_id, '') is not null;

    return jsonb_build_object(
        'kbk_donations',
        coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'id', d -> 'id',
                    'donor',
                    case
                        when coalesce((d ->> 'publicRecognition')::boolean, false)
                             and not coalesce((d ->> 'anonymous')::boolean, false)
                             and length(trim(coalesce(d ->> 'donor', ''))) > 0
                        then split_part(trim(d ->> 'donor'), ' ', 1) || ' ' ||
                             upper(left(split_part(trim(d ->> 'donor'), ' ',
                                 array_length(string_to_array(trim(d ->> 'donor'), ' '), 1)), 1)) || '.'
                        else 'Anonymous Donor'
                    end,
                    'publicRecognition', coalesce((d ->> 'publicRecognition')::boolean, false),
                    'anonymous', coalesce((d ->> 'anonymous')::boolean, true),
                    'type', d -> 'type',
                    'amount', d -> 'amount',
                    'item', d -> 'item',
                    'quantity', d -> 'quantity',
                    'unit', d -> 'unit',
                    'category', d -> 'category',
                    'date', d -> 'date',
                    'status', d -> 'status',
                    'projectId', d -> 'projectId',
                    'allocations',
                    coalesce((
                        select jsonb_agg(jsonb_build_object(
                            'purpose', a ->> 'purpose',
                            'amount', a -> 'amount',
                            'date', a ->> 'date'
                        ))
                        from jsonb_array_elements(coalesce(d -> 'allocations', '[]'::jsonb)) a
                    ), '[]'::jsonb)
                )
            )
            from jsonb_array_elements(coalesce(donations, '[]'::jsonb)) d
            where lower(coalesce(d ->> 'status', '')) in ('verified', 'allocated', 'distributed', 'completed')
        ), '[]'::jsonb),
        'kbk_projects',
        coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p -> 'id',
                'name', p -> 'name',
                'budget', p -> 'budget',
                'description', p -> 'description',
                'status', p -> 'status'
            ))
            from jsonb_array_elements(coalesce(projects, '[]'::jsonb)) p
        ), '[]'::jsonb),
        'kbk_beneficiaries', '[]'::jsonb,
        'kbk_distributions',
        coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', d -> 'id',
                'projectId', d -> 'projectId',
                'category', d -> 'category',
                'kind', case when d ->> 'kind' in ('cash', 'in-kind') then d ->> 'kind' else null end,
                'cashAmount', case when jsonb_typeof(d -> 'cashAmount') = 'number' then d -> 'cashAmount' else 'null'::jsonb end,
                'itemQuantity', case when jsonb_typeof(d -> 'itemQuantity') = 'number' then d -> 'itemQuantity' else 'null'::jsonb end,
                'itemName', case when d ->> 'kind' = 'in-kind' then d ->> 'itemName' else null end,
                'itemUnit', case when d ->> 'kind' = 'in-kind' then d ->> 'itemUnit' else null end,
                'quantity', case when coalesce(d ->> 'quantity', '') ~* '^\s*[0-9]+([.,][0-9]+)?\s*(pack|packs|set|sets|kit|kits|box|boxes|piece|pieces|pc|pcs|bag|bags|meal|meals|item|items|unit|units|bottle|bottles)?\s*$' then d ->> 'quantity' else null end,
                'date', d -> 'date',
                'confirmed', d -> 'confirmed',
                'status', d -> 'status'
            ))
            from jsonb_array_elements(coalesce(distributions, '[]'::jsonb)) d
            where lower(coalesce(d ->> 'status', '')) in ('distributed', 'completed')
        ), '[]'::jsonb),
        'kbk_expenses', '[]'::jsonb,
        'kbk_inventory',
        coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', i -> 'id',
                'name', i -> 'name',
                'category', i -> 'category',
                'quantity', i -> 'quantity',
                'unit', i -> 'unit',
                'targetQuantity', i -> 'targetQuantity',
                'urgent', i -> 'urgent',
                'showPublicNeed', i -> 'showPublicNeed'
            ))
            from jsonb_array_elements(coalesce(inventory, '[]'::jsonb)) i
            where coalesce((i ->> 'showPublicNeed')::boolean, false)
        ), '[]'::jsonb),
        'kbk_public_metadata', jsonb_build_object(
            'uniqueDonors', coalesce(public_donor_count, 0),
            'beneficiariesHelped', coalesce(public_beneficiary_count, 0)
        )
    );
end;
$$;
