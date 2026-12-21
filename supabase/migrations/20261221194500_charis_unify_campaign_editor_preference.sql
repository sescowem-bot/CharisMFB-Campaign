-- Reuse the existing editor_mode workspace setting; avoid two competing preferences.
BEGIN;

ALTER TABLE public.charis_direct_settings
  ADD COLUMN IF NOT EXISTS editor_mode text NOT NULL DEFAULT 'lit-pigeon';
ALTER TABLE public.charis_direct_settings
  DROP CONSTRAINT IF EXISTS charis_direct_settings_editor_mode_check;
ALTER TABLE public.charis_direct_settings
  ADD CONSTRAINT charis_direct_settings_editor_mode_check
  CHECK (editor_mode IN ('lit-pigeon','legacy'));

UPDATE public.charis_direct_settings
SET editor_mode=campaign_editor
WHERE campaign_editor IN ('lit-pigeon','legacy');

ALTER TABLE public.charis_direct_settings DROP CONSTRAINT IF EXISTS charis_direct_settings_campaign_editor_check;

ALTER TABLE public.charis_direct_settings
  DROP COLUMN IF EXISTS campaign_editor;

CREATE OR REPLACE FUNCTION public.charis_direct_editor_preference_save_113(
  p_org uuid,
  p_editor text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first';
  END IF;
  IF NOT public.charis_direct_is_admin(p_org) THEN
    RAISE EXCEPTION 'Communication administrator access required';
  END IF;
  IF p_editor NOT IN ('lit-pigeon','legacy') THEN
    RAISE EXCEPTION 'Choose a supported visual editor';
  END IF;

  UPDATE public.charis_direct_settings
  SET editor_mode=p_editor,updated_by=auth.uid(),updated_at=now()
  WHERE organization_id=p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Communication settings are not configured for this workspace';
  END IF;

  INSERT INTO public.audit_logs(
    organization_id,actor_id,action,entity_type,entity_id,details
  ) VALUES (
    p_org,auth.uid(),'direct.editor_preference_updated','communications',p_org::text,
    jsonb_build_object('editor_mode',p_editor)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.charis_direct_editor_preference_save_113(uuid,text)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_editor_preference_save_113(uuid,text)
  TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
