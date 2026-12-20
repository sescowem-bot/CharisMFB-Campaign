-- Email-only claim path for the scheduled worker.
-- SMS remains available through its separate workflow until a dedicated,
-- configured SMS transport is enabled.
CREATE OR REPLACE FUNCTION public.charis_direct_claim_email_worker_111(p_org uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Server worker only';
  END IF;
  IF p_org IS NULL THEN
    RAISE EXCEPTION 'Organisation scope required';
  END IF;

  SELECT r.id
    INTO v_id
  FROM public.charis_direct_recipients r
  JOIN public.charis_direct_messages m
    ON m.id = r.message_id
   AND m.organization_id = r.organization_id
  WHERE r.organization_id = p_org
    AND r.status = 'pending'
    AND m.channel = 'email'
    AND m.status IN ('queued', 'sending')
    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())
    AND NOT EXISTS (
      SELECT 1
      FROM public.charis_direct_recipients prior
      WHERE prior.organization_id = r.organization_id
        AND prior.message_id = r.message_id
        AND r.delivery_batch IS NOT NULL
        AND prior.delivery_batch IS NOT NULL
        AND prior.delivery_batch < r.delivery_batch
        AND prior.status IN ('pending', 'sending')
    )
  ORDER BY r.created_at, r.id
  FOR UPDATE OF r SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.charis_direct_recipients
  SET status = 'sending', updated_at = now()
  WHERE id = v_id;

  UPDATE public.charis_direct_messages
  SET status = 'sending', updated_at = now()
  WHERE id = (
    SELECT message_id
    FROM public.charis_direct_recipients
    WHERE id = v_id
  )
  AND organization_id = p_org
  AND status = 'queued';

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.charis_direct_claim_email_worker_111(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_claim_email_worker_111(uuid) TO service_role;
