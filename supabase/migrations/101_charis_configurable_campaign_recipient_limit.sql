-- 101: Make the campaign audience limit administrator-configurable up to the daily policy.
-- 50-recipient delivery groups remain an internal queueing detail, not a campaign cap.
BEGIN;

ALTER TABLE public.charis_direct_settings
  DROP CONSTRAINT IF EXISTS charis_direct_settings_max_recipients_check;
ALTER TABLE public.charis_direct_settings
  ADD CONSTRAINT charis_direct_settings_max_recipients_check
  CHECK (max_recipients BETWEEN 1 AND 10000);

ALTER TABLE public.charis_direct_messages
  DROP CONSTRAINT IF EXISTS charis_direct_messages_recipient_count_check;
ALTER TABLE public.charis_direct_messages
  ADD CONSTRAINT charis_direct_messages_recipient_count_check
  CHECK (recipient_count BETWEEN 1 AND 10000);

ALTER TABLE public.charis_direct_recipients
  DROP CONSTRAINT IF EXISTS charis_direct_delivery_batch_082;
ALTER TABLE public.charis_direct_recipients
  ADD CONSTRAINT charis_direct_delivery_batch_082
  CHECK (delivery_batch IS NULL OR delivery_batch BETWEEN 1 AND 200);

-- Preserve the existing max_recipients value. The administrator controls it in
-- Communication Settings; do not silently set it to 500 or another fixed value.
-- The existing Charis daily policy is set to 10,000 by migration 100.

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
  IF p_max NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Choose a campaign recipient limit between 1 and 10,000';
  END IF;
  IF p_daily NOT BETWEEN 500 AND 10000 OR p_max>p_daily THEN
    RAISE EXCEPTION 'The daily limit must be between 500 and 10,000 and cannot be lower than the campaign limit';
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

CREATE OR REPLACE FUNCTION public.charis_direct_claim_batch_098(
  p_org uuid,p_message uuid,p_batch smallint
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
  IF p_org IS NULL OR p_message IS NULL OR p_batch IS NULL OR p_batch NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Invalid delivery batch';
  END IF;
  SELECT r.id INTO v_id
  FROM public.charis_direct_recipients r
  JOIN public.charis_direct_messages m ON m.id=r.message_id AND m.organization_id=r.organization_id
  WHERE r.organization_id=p_org AND r.message_id=p_message AND r.delivery_batch=p_batch
    AND r.status='pending' AND m.channel='email' AND m.status IN ('queued','sending')
    AND (m.scheduled_at IS NULL OR m.scheduled_at<=now())
    AND NOT EXISTS (
      SELECT 1 FROM public.charis_direct_recipients prior
      WHERE prior.organization_id=r.organization_id AND prior.message_id=r.message_id
        AND prior.delivery_batch IS NOT NULL AND prior.delivery_batch<r.delivery_batch
        AND prior.status IN ('pending','sending')
    )
  ORDER BY r.created_at,r.id FOR UPDATE OF r SKIP LOCKED LIMIT 1;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.charis_direct_recipients SET status='sending',updated_at=now() WHERE id=v_id;
  UPDATE public.charis_direct_messages SET status='sending',updated_at=now()
    WHERE id=p_message AND organization_id=p_org AND status='queued';
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.charis_direct_claim_batch_098(uuid,uuid,smallint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_claim_batch_098(uuid,uuid,smallint) TO service_role;

COMMIT;
NOTIFY pgrst,'reload schema';
