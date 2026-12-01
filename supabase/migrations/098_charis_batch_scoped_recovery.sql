-- 098: Explicit, safely scoped processing for a single 50-recipient delivery group.
-- Pending recipients are still revalidated by the delivery worker immediately before submission.
BEGIN;
CREATE OR REPLACE FUNCTION public.charis_direct_claim_batch_098(
  p_org uuid,p_message uuid,p_batch smallint
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Server worker only'; END IF;
  IF p_org IS NULL OR p_message IS NULL OR p_batch NOT BETWEEN 1 AND 10 THEN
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
