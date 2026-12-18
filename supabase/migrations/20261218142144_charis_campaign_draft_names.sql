-- Draft organisation labels and secure rename support.
BEGIN;
ALTER TABLE public.charis_shared_campaign_drafts
  ADD COLUMN IF NOT EXISTS draft_name text NOT NULL DEFAULT '';
ALTER TABLE public.charis_shared_campaign_drafts
  DROP CONSTRAINT IF EXISTS charis_shared_campaign_drafts_draft_name_check;
ALTER TABLE public.charis_shared_campaign_drafts
  ADD CONSTRAINT charis_shared_campaign_drafts_draft_name_check CHECK (length(draft_name) <= 160);

DROP FUNCTION IF EXISTS public.charis_shared_campaign_draft_list(uuid);
CREATE FUNCTION public.charis_shared_campaign_draft_list(p_org uuid)
RETURNS TABLE(id uuid,subject text,draft_name text,channel text,step integer,updated_at timestamptz,updated_by uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 RETURN QUERY
 SELECT d.id,d.subject,d.draft_name,d.channel,d.step,d.updated_at,d.updated_by
 FROM public.charis_shared_campaign_drafts d
 WHERE d.organization_id=p_org
 ORDER BY d.updated_at DESC LIMIT 100;
END;$$;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_list(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_list(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.charis_shared_campaign_draft_rename(p_org uuid,p_id uuid,p_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Campaign access is required';
 END IF;
 IF length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 160 THEN
  RAISE EXCEPTION 'Draft name must be between 1 and 160 characters';
 END IF;
 UPDATE public.charis_shared_campaign_drafts
 SET draft_name=btrim(p_name),updated_by=auth.uid(),updated_at=now()
 WHERE organization_id=p_org AND id=p_id;
 RETURN FOUND;
END;$$;
REVOKE ALL ON FUNCTION public.charis_shared_campaign_draft_rename(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_shared_campaign_draft_rename(uuid,uuid,text) TO authenticated;
COMMIT;
