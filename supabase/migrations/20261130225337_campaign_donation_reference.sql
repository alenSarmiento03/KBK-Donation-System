-- Optional reference to the campaign selected by a donor. This does not
-- record a received donation or change any campaign totals.
alter table public.kbk_online_donation_submissions
  add column campaign_project_id bigint
  check (campaign_project_id is null or campaign_project_id > 0);
