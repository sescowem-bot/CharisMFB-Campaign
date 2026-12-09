-- 107: Keep the delivery queue moving when one provider outcome is uncertain.
-- Unknown recipients remain isolated and are never selected for resend. Other pending
-- recipients may continue through ordered batches while webhook reconciliation catches up.
BEGIN;

CREATE OR REPLACE FUNCTION public.charis_direct_finish(
  p_id uuid,p_status text,p_provider text,p_provider_id text,p_error text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_msg uuid;v_org uuid;
BEGIN
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Server worker only'; END IF;
  IF p_status NOT IN ('accepted','failed','unknown','skipped') THEN
    RAISE EXCEPTION 'Invalid outcome';
  END IF;

  UPDATE public.charis_direct_recipients
  SET status=p_status,
      provider=left(p_provider,30),
      provider_message_id=left(p_provider_id,250),
      error_code=left(p_error,140),
      updated_at=now()
  WHERE id=p_id AND status='sending'
  RETURNING message_id,organization_id INTO v_msg,v_org;

  IF v_msg IS NULL THEN RAISE EXCEPTION 'Recipient is not actively claimed'; END IF;

  -- A network-uncertain recipient stays 'unknown' and is never claimed again.
  -- It must not pause unrelated, still-pending recipients in later delivery batches.
  -- Provider webhooks can still reconcile the unknown row independently.
  IF NOT EXISTS(
    SELECT 1 FROM public.charis_direct_recipients
    WHERE message_id=v_msg AND organization_id=v_org
      AND status IN ('pending','sending')
  ) THEN
    UPDATE public.charis_direct_messages
    SET status='completed',updated_at=now()
    WHERE id=v_msg AND organization_id=v_org
      AND status IN ('queued','sending','paused');
  ELSE
    UPDATE public.charis_direct_messages
    SET status='sending',updated_at=now()
    WHERE id=v_msg AND organization_id=v_org
      AND status IN ('queued','paused');
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.charis_direct_finish(uuid,text,text,text,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_finish(uuid,text,text,text,text)
  TO service_role;

COMMIT;
NOTIFY pgrst,'reload schema';
