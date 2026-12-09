-- 100: Make preliminary email validation configurable and raise the Charis daily app limit to 10,000.
-- This changes application policy only; SendByte/provider account quotas still apply.
BEGIN;

ALTER TABLE public.charis_direct_settings
  ADD COLUMN IF NOT EXISTS email_preflight_required boolean NOT NULL DEFAULT false;

ALTER TABLE public.charis_direct_settings
  ALTER COLUMN daily_recipient_limit SET DEFAULT 10000;

ALTER TABLE public.charis_direct_settings
  DROP CONSTRAINT IF EXISTS charis_direct_settings_daily_recipient_limit_check;

ALTER TABLE public.charis_direct_settings
  ADD CONSTRAINT charis_direct_settings_daily_recipient_limit_check
  CHECK (daily_recipient_limit BETWEEN 500 AND 10000);

-- Raise existing Charis workspaces to the requested 10,000-recipient daily application limit.
UPDATE public.charis_direct_settings
SET daily_recipient_limit=10000,
    max_recipients=500,
    email_preflight_required=false,
    updated_at=now()
WHERE organization_id IN (
  SELECT id FROM public.organizations WHERE slug='charis-mfb'
);

CREATE OR REPLACE FUNCTION public.charis_direct_settings_save_100(
  p_org uuid,
  p_approval boolean,
  p_email boolean,
  p_sms boolean,
  p_max integer,
  p_daily integer,
  p_email_preflight_required boolean
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.charis_direct_is_admin(p_org) THEN
    RAISE EXCEPTION 'Communication administrator access required';
  END IF;
  IF p_max NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Select 1–500 recipients per campaign';
  END IF;
  IF p_daily NOT BETWEEN 500 AND 10000 THEN
    RAISE EXCEPTION 'Select a daily limit between 500 and 10,000';
  END IF;

  INSERT INTO public.charis_direct_settings(
    organization_id,approval_required,email_enabled,sms_enabled,
    max_recipients,daily_recipient_limit,email_preflight_required,updated_by
  ) VALUES (
    p_org,p_approval,p_email,p_sms,p_max,p_daily,
    coalesce(p_email_preflight_required,false),auth.uid()
  )
  ON CONFLICT(organization_id) DO UPDATE SET
    approval_required=excluded.approval_required,
    email_enabled=excluded.email_enabled,
    sms_enabled=excluded.sms_enabled,
    max_recipients=excluded.max_recipients,
    daily_recipient_limit=excluded.daily_recipient_limit,
    email_preflight_required=excluded.email_preflight_required,
    updated_by=excluded.updated_by,
    updated_at=now();

  INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
  VALUES(
    p_org,auth.uid(),'direct.settings_updated','communications',p_org::text,
    jsonb_build_object(
      'approval_required',p_approval,
      'email_enabled',p_email,
      'sms_enabled',p_sms,
      'max_recipients',p_max,
      'daily_recipient_limit',p_daily,
      'email_preflight_required',coalesce(p_email_preflight_required,false)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.charis_direct_settings_save_100(uuid,boolean,boolean,boolean,integer,integer,boolean)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_settings_save_100(uuid,boolean,boolean,boolean,integer,integer,boolean)
  TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
