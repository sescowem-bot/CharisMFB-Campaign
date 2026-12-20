-- Persist the reusable footer selection with both local and shared campaign drafts.
BEGIN;
ALTER TABLE public.charis_shared_campaign_drafts
  ADD COLUMN IF NOT EXISTS footer_id uuid REFERENCES public.email_footers(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_save_with_footer_116(
 p_org uuid,p_id uuid,p_subject text,p_body text,p_design jsonb,p_footer_id uuid,
 p_channel text,p_purpose text,p_product text,p_audience text,p_contact_ids uuid[],
 p_list uuid,p_cc text[],p_bcc text[],p_step integer,p_mode text,p_send_at text,
 p_template_id text,p_simple_style text,p_simple_greeting text,p_show_product boolean,p_email_provider text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 IF p_footer_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.email_footers f WHERE f.id=p_footer_id AND f.organization_id=p_org
 ) THEN RAISE EXCEPTION 'Selected email footer is unavailable'; END IF;
 v_id:=public.charis_shared_campaign_draft_save(
  p_org,p_id,p_subject,p_body,p_design,p_channel,p_purpose,p_product,p_audience,
  p_contact_ids,p_list,p_cc,p_bcc,p_step,p_mode,p_send_at,p_template_id,
  p_simple_style,p_simple_greeting,p_show_product,p_email_provider
 );
 UPDATE public.charis_shared_campaign_drafts
 SET footer_id=p_footer_id,updated_at=now()
 WHERE organization_id=p_org AND id=v_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Saved campaign draft is unavailable'; END IF;
 RETURN v_id;
END;$$;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_save_with_footer_116(uuid,uuid,text,text,jsonb,uuid,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_save_with_footer_116(uuid,uuid,text,text,jsonb,uuid,text,text,text,text,uuid[],uuid,text[],text[],integer,text,text,text,text,text,boolean,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
