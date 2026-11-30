-- 095: Permit retry after a transient DNS check only once the address is revalidated.
CREATE OR REPLACE FUNCTION public.charis_direct_requeue_093(
  p_org uuid,
  p_message uuid,
  p_recipient_ids uuid[],
  p_actor uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_count integer;
BEGIN
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Server worker only'; END IF;
  IF p_org IS NULL OR p_message IS NULL OR p_actor IS NULL
     OR (p_recipient_ids IS NOT NULL AND cardinality(p_recipient_ids) NOT BETWEEN 1 AND 100) THEN
    RAISE EXCEPTION 'Invalid retry request';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.charis_direct_messages m
    WHERE m.id=p_message AND m.organization_id=p_org
      AND m.channel='email' AND m.status IN ('queued','sending')
  ) THEN RAISE EXCEPTION 'Campaign is not active for retry'; END IF;

  WITH eligible AS (
    SELECT r.id,r.error_code
    FROM public.charis_direct_recipients r
    WHERE r.organization_id=p_org AND r.message_id=p_message
      AND r.status='failed'
      AND r.retry_attempts<5
      AND r.error_code IN (
        'preparation_failed','sender_preparation_failed','provider_rate_limit',
        'provider_http_429','soft_bounce','email_domain_validation_unknown'
      )
      AND (r.provider_message_id IS NULL OR r.error_code='soft_bounce')
      AND (
        r.error_code<>'email_domain_validation_unknown'
        OR EXISTS(
          SELECT 1 FROM public.contacts c
          WHERE c.id=r.contact_id AND c.organization_id=p_org
            AND c.email_validation_status='valid'
            AND c.email_validated_at>now()-interval '24 hours'
            AND lower(c.email)=lower(r.recipient_email)
        )
      )
      AND (p_recipient_ids IS NULL OR r.id=ANY(p_recipient_ids))
    ORDER BY r.updated_at,r.id
    LIMIT 100
    FOR UPDATE
  ), logged AS (
    INSERT INTO public.charis_direct_retry_events_093(
      organization_id,message_id,recipient_id,actor_id,previous_error,previous_provider_message_id
    )
    SELECT p_org,p_message,e.id,p_actor,e.error_code,r.provider_message_id
    FROM eligible e JOIN public.charis_direct_recipients r ON r.id=e.id
    RETURNING recipient_id
  )
  UPDATE public.charis_direct_recipients r
  SET status='pending',
      retry_attempts=retry_attempts+1,
      last_retry_at=now(),
      last_retry_by=p_actor,
      provider=NULL,
      provider_message_id=NULL,
      error_code=NULL,
      updated_at=now()
  WHERE r.id IN (SELECT recipient_id FROM logged);
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid) TO service_role;
