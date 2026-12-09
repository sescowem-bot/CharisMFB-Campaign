-- 106: organisation-shared campaign drafts and optional email header branding.
-- Drafts are never sent by saving; every send still uses the existing confirmed-send workflow.
BEGIN;

ALTER TABLE public.organization_branding
  ADD COLUMN IF NOT EXISTS email_header_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.charis_shared_campaign_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 180),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  design jsonb,
  channel text NOT NULL DEFAULT 'email' CHECK (channel IN ('email','sms')),
  purpose text NOT NULL DEFAULT 'general_notice' CHECK (purpose IN ('general_notice','service_notice','account_update')),
  product text NOT NULL DEFAULT 'general' CHECK (product IN ('general','savings','current','fixed_deposit','loans','mobile_app','other')),
  audience text NOT NULL DEFAULT 'selected' CHECK (audience IN ('selected','list','all')),
  contact_ids uuid[] NOT NULL DEFAULT '{}',
  list_id uuid,
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  step integer NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  mode text NOT NULL DEFAULT 'now' CHECK (mode IN ('now','later')),
  send_at text NOT NULL DEFAULT '',
  template_id text NOT NULL DEFAULT '',
  simple_style text NOT NULL DEFAULT 'classic' CHECK (simple_style IN ('classic','modern','minimal','announcement')),
  simple_greeting text NOT NULL DEFAULT 'Hello {{first_name}},',
  show_product boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT charis_shared_draft_list_fk FOREIGN KEY (organization_id,list_id)
    REFERENCES public.contact_lists(organization_id,id) ON DELETE SET NULL (list_id)
);

CREATE INDEX IF NOT EXISTS charis_shared_campaign_drafts_org_updated
  ON public.charis_shared_campaign_drafts(organization_id,updated_at DESC);

ALTER TABLE public.charis_shared_campaign_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.charis_shared_campaign_drafts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_save(
 p_org uuid,p_id uuid,p_subject text,p_body text,p_design jsonb,p_channel text,
 p_purpose text,p_product text,p_audience text,p_contact_ids uuid[],p_list uuid,
 p_cc text[],p_bcc text[],p_step integer,p_mode text,p_send_at text,
 p_template_id text,p_simple_style text,p_simple_greeting text,p_show_product boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 IF length(coalesce(p_subject,''))>180 OR length(coalesce(p_body,''))>2000
   OR p_channel NOT IN ('email','sms')
   OR p_purpose NOT IN ('general_notice','service_notice','account_update')
   OR p_product NOT IN ('general','savings','current','fixed_deposit','loans','mobile_app','other')
   OR p_audience NOT IN ('selected','list','all')
   OR p_step NOT BETWEEN 0 AND 3 OR p_mode NOT IN ('now','later')
   OR p_simple_style NOT IN ('classic','modern','minimal','announcement')
   OR length(coalesce(p_send_at,''))>24 OR length(coalesce(p_template_id,''))>120
   OR length(coalesce(p_simple_greeting,''))>200
   OR coalesce(cardinality(p_contact_ids),0)>10000
   OR coalesce(cardinality(p_cc),0)>10 OR coalesce(cardinality(p_bcc),0)>10
 THEN RAISE EXCEPTION 'Invalid saved campaign draft'; END IF;
 IF p_design IS NOT NULL THEN
  IF jsonb_typeof(p_design) IS DISTINCT FROM 'object'
    OR p_design->>'version' IS DISTINCT FROM '1'
    OR jsonb_typeof(p_design->'blocks') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'Invalid saved email design'; END IF;
  IF length(p_design::text)>30000
    OR jsonb_array_length(p_design->'blocks') NOT BETWEEN 1 AND 30
  THEN RAISE EXCEPTION 'Invalid saved email design'; END IF;
 END IF;
 IF p_audience='list' AND p_list IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.contact_lists l WHERE l.organization_id=p_org AND l.id=p_list
 ) THEN RAISE EXCEPTION 'Saved contact group is unavailable'; END IF;
 IF p_audience<>'list' AND p_list IS NOT NULL THEN RAISE EXCEPTION 'Unexpected saved contact group'; END IF;
 IF p_id IS NULL THEN
  INSERT INTO public.charis_shared_campaign_drafts(
   organization_id,created_by,updated_by,subject,body,design,channel,purpose,product,
   audience,contact_ids,list_id,cc_emails,bcc_emails,step,mode,send_at,template_id,
   simple_style,simple_greeting,show_product
  ) VALUES(
   p_org,auth.uid(),auth.uid(),coalesce(p_subject,''),coalesce(p_body,''),p_design,p_channel,
   p_purpose,p_product,p_audience,coalesce(p_contact_ids,'{}'),p_list,coalesce(p_cc,'{}'),
   coalesce(p_bcc,'{}'),p_step,p_mode,coalesce(p_send_at,''),coalesce(p_template_id,''),
   p_simple_style,coalesce(p_simple_greeting,'Hello {{first_name}},'),coalesce(p_show_product,false)
  ) RETURNING id INTO v_id;
 ELSE
  UPDATE public.charis_shared_campaign_drafts SET
   updated_by=auth.uid(),subject=coalesce(p_subject,''),body=coalesce(p_body,''),design=p_design,
   channel=p_channel,purpose=p_purpose,product=p_product,audience=p_audience,
   contact_ids=coalesce(p_contact_ids,'{}'),list_id=p_list,cc_emails=coalesce(p_cc,'{}'),
   bcc_emails=coalesce(p_bcc,'{}'),step=p_step,mode=p_mode,send_at=coalesce(p_send_at,''),
   template_id=coalesce(p_template_id,''),simple_style=p_simple_style,
   simple_greeting=coalesce(p_simple_greeting,'Hello {{first_name}},'),
   show_product=coalesce(p_show_product,false),updated_at=now()
  WHERE id=p_id AND organization_id=p_org
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Saved campaign draft is unavailable'; END IF;
 END IF;
 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 VALUES(p_org,auth.uid(),'direct.shared_draft_saved','shared_campaign_draft',v_id::text);
 RETURN v_id;
END;$$;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_list(p_org uuid)
RETURNS TABLE(id uuid,subject text,channel text,step integer,updated_at timestamptz,updated_by uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 RETURN QUERY SELECT d.id,d.subject,d.channel,d.step,d.updated_at,d.updated_by
 FROM public.charis_shared_campaign_drafts d
 WHERE d.organization_id=p_org ORDER BY d.updated_at DESC LIMIT 30;
END;$$;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_get(p_org uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 SELECT to_jsonb(d) - 'created_by' INTO v_result
 FROM public.charis_shared_campaign_drafts d
 WHERE d.organization_id=p_org AND d.id=p_id;
 IF v_result IS NULL THEN RAISE EXCEPTION 'Saved campaign draft is unavailable'; END IF;
 RETURN v_result;
END;$$;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_delete(p_org uuid,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 DELETE FROM public.charis_shared_campaign_drafts
 WHERE organization_id=p_org AND id=p_id;
 RETURN FOUND;
END;$$;

REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_list(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_get(uuid,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_delete(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_save(uuid,uuid,text,text,jsonb,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_list(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_get(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_delete(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.charis_save_email_header_setting(p_org uuid,p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.can_edit_company_design(p_org) THEN
  RAISE EXCEPTION 'Company branding access is required';
 END IF;
 UPDATE public.organization_branding
 SET email_header_enabled=coalesce(p_enabled,false)
 WHERE organization_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save company branding before changing the email header'; END IF;
END;$$;
REVOKE ALL ON FUNCTION public.charis_save_email_header_setting(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_save_email_header_setting(uuid,boolean) TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
