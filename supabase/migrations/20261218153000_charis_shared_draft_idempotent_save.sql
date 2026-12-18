-- Make first-save retries idempotent by accepting a client-generated draft UUID.
CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_save(
 p_org uuid, p_id uuid, p_subject text, p_body text, p_design jsonb,
 p_channel text, p_purpose text, p_product text, p_audience text,
 p_contact_ids uuid[], p_list uuid, p_cc text[], p_bcc text[], p_step integer,
 p_mode text, p_send_at text, p_template_id text, p_simple_style text,
 p_simple_greeting text, p_show_product boolean, p_email_provider text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 IF length(coalesce(p_subject,''))>180 OR length(coalesce(p_body,''))>20000
   OR p_channel NOT IN ('email','sms')
   OR p_purpose NOT IN ('general_notice','service_notice','account_update')
   OR p_product NOT IN ('general','savings','current','fixed_deposit','loans','mobile_app','other')
   OR p_audience NOT IN ('selected','list','all')
   OR p_step NOT BETWEEN 0 AND 3 OR p_mode NOT IN ('now','later')
   OR p_simple_style NOT IN ('classic','modern','minimal','announcement')
   OR p_email_provider NOT IN ('sendbyte','resend','brevo')
   OR length(coalesce(p_send_at,''))>24 OR length(coalesce(p_template_id,''))>120
   OR length(coalesce(p_simple_greeting,''))>200
   OR coalesce(cardinality(p_contact_ids),0)>10000
   OR coalesce(cardinality(p_cc),0)>10 OR coalesce(cardinality(p_bcc),0)>10
 THEN RAISE EXCEPTION 'Invalid saved campaign draft'; END IF;
 IF p_design IS NOT NULL THEN
  IF jsonb_typeof(p_design) IS DISTINCT FROM 'object'
    OR p_design->>'version' IS DISTINCT FROM '1'
    OR jsonb_typeof(p_design->'blocks') IS DISTINCT FROM 'array'
    OR length(p_design::text)>30000
    OR jsonb_array_length(p_design->'blocks') NOT BETWEEN 1 AND 30
  THEN RAISE EXCEPTION 'Invalid saved email design'; END IF;
 END IF;
 IF p_audience='list' AND p_list IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.contact_lists l WHERE l.organization_id=p_org AND l.id=p_list
 ) THEN RAISE EXCEPTION 'Saved contact group is unavailable'; END IF;
 IF p_audience<>'list' AND p_list IS NOT NULL THEN RAISE EXCEPTION 'Unexpected saved contact group'; END IF;

 INSERT INTO public.charis_shared_campaign_drafts(
  id,organization_id,created_by,updated_by,subject,body,design,channel,purpose,product,
  audience,contact_ids,list_id,cc_emails,bcc_emails,step,mode,send_at,template_id,
  simple_style,simple_greeting,show_product,email_provider
 ) VALUES(
  coalesce(p_id,gen_random_uuid()),p_org,auth.uid(),auth.uid(),coalesce(p_subject,''),coalesce(p_body,''),
  p_design,p_channel,p_purpose,p_product,p_audience,coalesce(p_contact_ids,'{}'),p_list,
  coalesce(p_cc,'{}'),coalesce(p_bcc,'{}'),p_step,p_mode,coalesce(p_send_at,''),
  coalesce(p_template_id,''),p_simple_style,coalesce(p_simple_greeting,'Hello {{first_name}},'),
  coalesce(p_show_product,false),coalesce(p_email_provider,'sendbyte')
 )
 ON CONFLICT(id) DO UPDATE SET
  updated_by=auth.uid(),subject=excluded.subject,body=excluded.body,design=excluded.design,
  channel=excluded.channel,purpose=excluded.purpose,product=excluded.product,audience=excluded.audience,
  contact_ids=excluded.contact_ids,list_id=excluded.list_id,cc_emails=excluded.cc_emails,
  bcc_emails=excluded.bcc_emails,step=excluded.step,mode=excluded.mode,send_at=excluded.send_at,
  template_id=excluded.template_id,simple_style=excluded.simple_style,
  simple_greeting=excluded.simple_greeting,show_product=excluded.show_product,
  email_provider=excluded.email_provider,updated_at=now()
 WHERE public.charis_shared_campaign_drafts.organization_id=p_org
 RETURNING id INTO v_id;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Saved campaign draft is unavailable'; END IF;

 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 VALUES(p_org,auth.uid(),'direct.shared_draft_saved','shared_campaign_draft',v_id::text);
 RETURN v_id;
END;$$;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) TO authenticated;
