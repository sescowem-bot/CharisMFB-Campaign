alter table public.charis_shared_campaign_drafts
 add column if not exists email_provider text not null default 'sendbyte';

alter table public.charis_shared_campaign_drafts
 drop constraint if exists charis_shared_campaign_drafts_email_provider_check;
alter table public.charis_shared_campaign_drafts
 add constraint charis_shared_campaign_drafts_email_provider_check
 check (email_provider in ('sendbyte','resend','brevo'));

create or replace function public.charis_shared_campaign_draft_save(
 p_org uuid, p_id uuid, p_subject text, p_body text, p_design jsonb,
 p_channel text, p_purpose text, p_product text, p_audience text,
 p_contact_ids uuid[], p_list uuid, p_cc text[], p_bcc text[], p_step integer,
 p_mode text, p_send_at text, p_template_id text, p_simple_style text,
 p_simple_greeting text, p_show_product boolean, p_email_provider text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_id uuid;
begin
 if auth.uid() is null or not public.charis_direct_can_send(p_org) then
  raise exception 'Campaign access is required';
 end if;
 if length(coalesce(p_subject,''))>180 or length(coalesce(p_body,''))>20000
   or p_channel not in ('email','sms')
   or p_purpose not in ('general_notice','service_notice','account_update')
   or p_product not in ('general','savings','current','fixed_deposit','loans','mobile_app','other')
   or p_audience not in ('selected','list','all')
   or p_step not between 0 and 3 or p_mode not in ('now','later')
   or p_simple_style not in ('classic','modern','minimal','announcement')
   or p_email_provider not in ('sendbyte','resend','brevo')
   or length(coalesce(p_send_at,''))>24 or length(coalesce(p_template_id,''))>120
   or length(coalesce(p_simple_greeting,''))>200
   or coalesce(cardinality(p_contact_ids),0)>10000
   or coalesce(cardinality(p_cc),0)>10 or coalesce(cardinality(p_bcc),0)>10
 then raise exception 'Invalid saved campaign draft'; end if;
 if p_design is not null then
  if jsonb_typeof(p_design) is distinct from 'object'
    or p_design->>'version' is distinct from '1'
    or jsonb_typeof(p_design->'blocks') is distinct from 'array'
  then raise exception 'Invalid saved email design'; end if;
  if length(p_design::text)>30000
    or jsonb_array_length(p_design->'blocks') not between 1 and 30
  then raise exception 'Invalid saved email design'; end if;
 end if;
 if p_audience='list' and p_list is not null and not exists(
  select 1 from public.contact_lists l where l.organization_id=p_org and l.id=p_list
 ) then raise exception 'Saved contact group is unavailable'; end if;
 if p_audience<>'list' and p_list is not null then raise exception 'Unexpected saved contact group'; end if;
 if p_id is null then
  insert into public.charis_shared_campaign_drafts(
   organization_id,created_by,updated_by,subject,body,design,channel,purpose,product,
   audience,contact_ids,list_id,cc_emails,bcc_emails,step,mode,send_at,template_id,
   simple_style,simple_greeting,show_product,email_provider
  ) values(
   p_org,auth.uid(),auth.uid(),coalesce(p_subject,''),coalesce(p_body,''),p_design,p_channel,
   p_purpose,p_product,p_audience,coalesce(p_contact_ids,'{}'),p_list,coalesce(p_cc,'{}'),
   coalesce(p_bcc,'{}'),p_step,p_mode,coalesce(p_send_at,''),coalesce(p_template_id,''),
   p_simple_style,coalesce(p_simple_greeting,'Hello {{first_name}},'),
   coalesce(p_show_product,false),coalesce(p_email_provider,'sendbyte')
  ) returning id into v_id;
 else
  update public.charis_shared_campaign_drafts set
   updated_by=auth.uid(),subject=coalesce(p_subject,''),body=coalesce(p_body,''),design=p_design,
   channel=p_channel,purpose=p_purpose,product=p_product,audience=p_audience,
   contact_ids=coalesce(p_contact_ids,'{}'),list_id=p_list,cc_emails=coalesce(p_cc,'{}'),
   bcc_emails=coalesce(p_bcc,'{}'),step=p_step,mode=p_mode,send_at=coalesce(p_send_at,''),
   template_id=coalesce(p_template_id,''),simple_style=p_simple_style,
   simple_greeting=coalesce(p_simple_greeting,'Hello {{first_name}},'),
   show_product=coalesce(p_show_product,false),email_provider=coalesce(p_email_provider,'sendbyte'),
   updated_at=now()
  where id=p_id and organization_id=p_org returning id into v_id;
  if v_id is null then raise exception 'Saved campaign draft is unavailable'; end if;
 end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'direct.shared_draft_saved','shared_campaign_draft',v_id::text);
 return v_id;
end;
$function$;

revoke all on function public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) from public;
grant execute on function public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) to authenticated;
