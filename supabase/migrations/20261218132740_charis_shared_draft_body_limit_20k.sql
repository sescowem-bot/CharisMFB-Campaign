alter table public.charis_shared_campaign_drafts
  drop constraint if exists charis_shared_campaign_drafts_body_check;

alter table public.charis_shared_campaign_drafts
  add constraint charis_shared_campaign_drafts_body_check
  check (length(body) <= 20000);
