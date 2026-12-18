-- Lit Pigeon: keep the editor document inside the existing shared email design JSON.
-- Legacy blocks remain in place as a compatibility fallback for existing Charis records.
BEGIN;

CREATE OR REPLACE FUNCTION public.save_email_template(
 p_id uuid,p_org uuid,p_name text,p_subject text,p_description text,p_category text,p_design jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;v_owner uuid;b jsonb;prop text;n numeric;
BEGIN
 IF p_org IS NULL THEN
  IF NOT public.is_platform_super_admin() THEN RAISE EXCEPTION 'Not authorized';END IF;
 ELSE
  IF NOT public.can_edit_company_design(p_org) THEN RAISE EXCEPTION 'Not authorized';END IF;
 END IF;
 IF length(trim(coalesce(p_name,''))) NOT BETWEEN 2 AND 120 OR length(coalesce(p_subject,''))>200 THEN RAISE EXCEPTION 'Invalid template name or subject';END IF;
 IF length(coalesce(p_description,''))>500 OR length(coalesce(p_category,''))>40 THEN RAISE EXCEPTION 'Invalid template metadata';END IF;
 IF jsonb_typeof(p_design) IS DISTINCT FROM 'object' OR length(p_design::text)>250000
  OR p_design->>'version' IS DISTINCT FROM '1' OR jsonb_typeof(p_design->'blocks') IS DISTINCT FROM 'array'
  OR CASE WHEN jsonb_typeof(p_design->'blocks')='array' THEN jsonb_array_length(p_design->'blocks') NOT BETWEEN 1 AND 30 ELSE true END THEN RAISE EXCEPTION 'Invalid email design';END IF;
 IF p_design ? 'pigeonDocument' AND (
  jsonb_typeof(p_design->'pigeonDocument') IS DISTINCT FROM 'object'
  OR p_design->'pigeonDocument'->>'version' IS DISTINCT FROM '1.0'
  OR jsonb_typeof(p_design->'pigeonDocument'->'body'->'rows') IS DISTINCT FROM 'array'
  OR length((p_design->'pigeonDocument')::text)>150000
 ) THEN RAISE EXCEPTION 'Invalid Lit Pigeon document';END IF;
 FOR b IN SELECT value FROM jsonb_array_elements(p_design->'blocks') LOOP
  IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR b->>'type' IS NULL OR jsonb_typeof(b->'text') IS DISTINCT FROM 'string'
   OR b->>'type' NOT IN ('heading','paragraph','button','divider','image','shape') OR length(coalesce(b->>'text',''))>5000
  THEN RAISE EXCEPTION 'Unsupported email block';END IF;
  IF b->>'type'='image' AND (p_org IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.charis_media_assets WHERE organization_id=p_org AND public_url=b->>'url'
  )) THEN RAISE EXCEPTION 'Email image must come from the bank-approved media library';END IF;
  IF b->>'type'='shape' THEN
   IF coalesce(b->>'shape','') NOT IN ('pill','banner','panel','rule','rectangle','circle')
    OR coalesce(b->>'color','') !~ '^#[0-9A-Fa-f]{6}$' OR length(b->>'text')>200
   THEN RAISE EXCEPTION 'Invalid shape style';END IF;
   FOREACH prop IN ARRAY ARRAY['textColor','borderColor'] LOOP
    IF b ? prop AND coalesce(b->>prop,'') !~ '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'Invalid shape color';END IF;
   END LOOP;
   IF b ? 'align' AND coalesce(b->>'align','') NOT IN ('left','center','right') THEN RAISE EXCEPTION 'Invalid alignment';END IF;
   FOREACH prop IN ARRAY ARRAY['borderWidth','padding','widthPercent','minHeight','fontSize'] LOOP
    IF b ? prop THEN
     IF jsonb_typeof(b->prop) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid shape size';END IF;
     n:=(b->>prop)::numeric;
     IF n<>trunc(n) OR n<0 OR (prop='borderWidth' AND n>12) OR (prop='padding' AND n>64)
      OR (prop='widthPercent' AND (n<25 OR n>100)) OR (prop='minHeight' AND n>400)
      OR (prop='fontSize' AND (n<12 OR n>48)) THEN RAISE EXCEPTION 'Invalid shape size';END IF;
    END IF;
   END LOOP;
  END IF;
 END LOOP;
 IF p_id IS NULL THEN
  INSERT INTO public.email_templates(organization_id,name,subject,description,category,design,created_by,updated_by)
  VALUES(p_org,trim(p_name),coalesce(p_subject,''),coalesce(p_description,''),coalesce(p_category,'general'),p_design,auth.uid(),auth.uid())
  RETURNING id INTO v_id;
 ELSE
  SELECT organization_id INTO v_owner FROM public.email_templates WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR v_owner IS DISTINCT FROM p_org THEN RAISE EXCEPTION 'Template not found in this workspace';END IF;
  UPDATE public.email_templates SET name=trim(p_name),subject=coalesce(p_subject,''),description=coalesce(p_description,''),
   category=coalesce(p_category,'general'),design=p_design,updated_at=now(),updated_by=auth.uid(),status='draft'
  WHERE id=p_id RETURNING id INTO v_id;
 END IF;
 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 VALUES(p_org,auth.uid(),'template.saved','email_template',v_id::text);
 RETURN v_id;
END;$$;
REVOKE ALL ON FUNCTION public.save_email_template(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_email_template(uuid,uuid,text,text,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.charis_direct_create_v2(
 p_org uuid,p_key uuid,p_title text,p_subject text,p_body text,p_purpose text,
 p_product text,p_channel text,p_audience text,p_contact_ids uuid[],p_list uuid,
 p_design jsonb DEFAULT NULL,p_scheduled_at timestamptz DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;v_owner uuid;
BEGIN
 IF p_scheduled_at IS NOT NULL AND (p_scheduled_at<now()+interval '5 minutes' OR p_scheduled_at>now()+interval '30 days') THEN
  RAISE EXCEPTION 'Choose a sending time between 5 minutes and 30 days from now';
 END IF;
 IF p_design IS NOT NULL AND (
  p_channel IS DISTINCT FROM 'email' OR jsonb_typeof(p_design) IS DISTINCT FROM 'object' OR p_design->>'version' IS DISTINCT FROM '1'
  OR jsonb_typeof(p_design->'blocks') IS DISTINCT FROM 'array' OR length(p_design::text)>250000
  OR CASE WHEN jsonb_typeof(p_design->'blocks')='array' THEN jsonb_array_length(p_design->'blocks') NOT BETWEEN 1 AND 30 ELSE true END
 ) THEN RAISE EXCEPTION 'Invalid email design';END IF;
 IF p_design IS NOT NULL AND p_design ? 'pigeonDocument' AND (
  jsonb_typeof(p_design->'pigeonDocument') IS DISTINCT FROM 'object'
  OR p_design->'pigeonDocument'->>'version' IS DISTINCT FROM '1.0'
  OR jsonb_typeof(p_design->'pigeonDocument'->'body'->'rows') IS DISTINCT FROM 'array'
  OR length((p_design->'pigeonDocument')::text)>150000
 ) THEN RAISE EXCEPTION 'Invalid Lit Pigeon document';END IF;
 SELECT id,created_by INTO v_id,v_owner FROM public.charis_direct_messages
 WHERE organization_id=p_org AND idempotency_key=p_key;
 IF FOUND THEN
  IF v_owner IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Campaign unavailable';END IF;
  RETURN v_id;
 END IF;
 v_id:=public.charis_direct_create(p_org,p_key,p_title,p_subject,p_body,p_purpose,p_product,p_channel,p_audience,p_contact_ids,p_list);
 UPDATE public.charis_direct_messages SET design=p_design,scheduled_at=p_scheduled_at,updated_at=now()
 WHERE id=v_id AND organization_id=p_org AND created_by=auth.uid() AND status IN ('queued','pending_approval');
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign creation could not be finalised';END IF;
 IF p_scheduled_at IS NOT NULL THEN
  INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
  VALUES(p_org,auth.uid(),'direct.campaign_scheduled','direct_message',v_id::text,jsonb_build_object('scheduled_at',p_scheduled_at));
 END IF;
 RETURN v_id;
END;$$;
REVOKE ALL ON FUNCTION public.charis_direct_create_v2(uuid,uuid,text,text,text,text,text,text,text,uuid[],uuid,jsonb,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_create_v2(uuid,uuid,text,text,text,text,text,text,text,uuid[],uuid,jsonb,timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_save(
 p_org uuid,p_id uuid,p_subject text,p_body text,p_design jsonb,p_channel text,p_purpose text,p_product text,p_audience text,
 p_contact_ids uuid[],p_list uuid,p_cc text[],p_bcc text[],p_step integer,p_mode text,p_send_at text,p_template_id text,
 p_simple_style text,p_simple_greeting text,p_show_product boolean,p_email_provider text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN RAISE EXCEPTION 'Campaign access is required';END IF;
 IF length(coalesce(p_subject,''))>180 OR length(coalesce(p_body,''))>20000
  OR p_channel NOT IN ('email','sms') OR p_purpose NOT IN ('general_notice','service_notice','account_update')
  OR p_product NOT IN ('general','savings','current','fixed_deposit','loans','mobile_app','other')
  OR p_audience NOT IN ('selected','list','all') OR p_step NOT BETWEEN 0 AND 3 OR p_mode NOT IN ('now','later')
  OR p_simple_style NOT IN ('classic','modern','minimal','announcement') OR p_email_provider NOT IN ('sendbyte','resend','brevo')
  OR length(coalesce(p_send_at,''))>24 OR length(coalesce(p_template_id,''))>120 OR length(coalesce(p_simple_greeting,''))>200
  OR coalesce(cardinality(p_contact_ids),0)>10000 OR coalesce(cardinality(p_cc),0)>10 OR coalesce(cardinality(p_bcc),0)>10
 THEN RAISE EXCEPTION 'Invalid saved campaign draft';END IF;
 IF p_design IS NOT NULL THEN
  IF jsonb_typeof(p_design) IS DISTINCT FROM 'object' OR p_design->>'version' IS DISTINCT FROM '1'
   OR jsonb_typeof(p_design->'blocks') IS DISTINCT FROM 'array' OR length(p_design::text)>250000
   OR CASE WHEN jsonb_typeof(p_design->'blocks')='array' THEN jsonb_array_length(p_design->'blocks') NOT BETWEEN 1 AND 30 ELSE true END
  THEN RAISE EXCEPTION 'Invalid saved email design';END IF;
  IF p_design ? 'pigeonDocument' AND (
   jsonb_typeof(p_design->'pigeonDocument') IS DISTINCT FROM 'object'
   OR p_design->'pigeonDocument'->>'version' IS DISTINCT FROM '1.0'
   OR jsonb_typeof(p_design->'pigeonDocument'->'body'->'rows') IS DISTINCT FROM 'array'
   OR length((p_design->'pigeonDocument')::text)>150000
  ) THEN RAISE EXCEPTION 'Invalid Lit Pigeon document';END IF;
 END IF;
 IF p_audience='list' AND p_list IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.contact_lists l WHERE l.organization_id=p_org AND l.id=p_list
 ) THEN RAISE EXCEPTION 'Saved contact group is unavailable';END IF;
 IF p_audience<>'list' AND p_list IS NOT NULL THEN RAISE EXCEPTION 'Unexpected saved contact group';END IF;
 INSERT INTO public.charis_shared_campaign_drafts(
  id,organization_id,created_by,updated_by,subject,body,design,channel,purpose,product,audience,contact_ids,list_id,
  cc_emails,bcc_emails,step,mode,send_at,template_id,simple_style,simple_greeting,show_product,email_provider
 ) VALUES(
  coalesce(p_id,gen_random_uuid()),p_org,auth.uid(),auth.uid(),coalesce(p_subject,''),coalesce(p_body,''),p_design,p_channel,
  p_purpose,p_product,p_audience,coalesce(p_contact_ids,'{}'),p_list,coalesce(p_cc,'{}'),coalesce(p_bcc,'{}'),p_step,p_mode,
  coalesce(p_send_at,''),coalesce(p_template_id,''),p_simple_style,coalesce(p_simple_greeting,'Hello {{first_name}},'),
  coalesce(p_show_product,false),coalesce(p_email_provider,'sendbyte')
 )
 ON CONFLICT(id) DO UPDATE SET updated_by=auth.uid(),subject=excluded.subject,body=excluded.body,design=excluded.design,
  channel=excluded.channel,purpose=excluded.purpose,product=excluded.product,audience=excluded.audience,
  contact_ids=excluded.contact_ids,list_id=excluded.list_id,cc_emails=excluded.cc_emails,bcc_emails=excluded.bcc_emails,
  step=excluded.step,mode=excluded.mode,send_at=excluded.send_at,template_id=excluded.template_id,
  simple_style=excluded.simple_style,simple_greeting=excluded.simple_greeting,show_product=excluded.show_product,
  email_provider=excluded.email_provider,updated_at=now()
 WHERE public.charis_shared_campaign_drafts.organization_id=p_org
 RETURNING id INTO v_id;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Saved campaign draft is unavailable';END IF;
 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 VALUES(p_org,auth.uid(),'direct.shared_draft_saved','shared_campaign_draft',v_id::text);
 RETURN v_id;
END;$$;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
