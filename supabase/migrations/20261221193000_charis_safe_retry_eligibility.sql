-- Tighten retries: recent validated email, live consent, no suppression,
-- and a currently verified/connected sender for sender-domain failures.
BEGIN;

CREATE INDEX IF NOT EXISTS charis_direct_retry_candidates_115
  ON public.charis_direct_recipients(organization_id,message_id,updated_at,id)
  WHERE status='failed' AND retry_attempts<5;

CREATE OR REPLACE FUNCTION public.charis_direct_requeue_093(
  p_org uuid,
  p_message uuid,
  p_recipient_ids uuid[],
  p_actor uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path=''
AS $function$
DECLARE
  v_count integer;
  v_status text;
  v_has_eligible boolean;
BEGIN
  IF p_org IS NULL OR p_message IS NULL OR p_actor IS NULL
     OR (p_recipient_ids IS NOT NULL AND cardinality(p_recipient_ids) NOT BETWEEN 1 AND 100) THEN
    RAISE EXCEPTION 'Invalid retry request';
  END IF;

  SELECT m.status INTO v_status
  FROM public.charis_direct_messages m
  WHERE m.id=p_message AND m.organization_id=p_org AND m.channel='email'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found'; END IF;
  IF v_status NOT IN ('queued','sending','completed') THEN
    RAISE EXCEPTION 'Campaign is not eligible for retry';
  END IF;

  IF v_status='completed' AND EXISTS(
    SELECT 1 FROM public.charis_direct_recipients r
    WHERE r.organization_id=p_org AND r.message_id=p_message
      AND r.status IN ('sending','unknown')
  ) THEN
    RAISE EXCEPTION 'Provider outcome is still unresolved; reconcile before retrying';
  END IF;

  SELECT EXISTS(
    SELECT 1
    FROM public.charis_direct_recipients r
    JOIN public.contacts c
      ON c.id=r.contact_id AND c.organization_id=p_org
    WHERE r.organization_id=p_org AND r.message_id=p_message
      AND r.status='failed'
      AND r.retry_attempts<5
      AND r.error_code IN (
        'preparation_failed','sender_preparation_failed','provider_rate_limit',
        'provider_http_429','soft_bounce','email_domain_validation_unknown',
        'sending_domain_not_verified'
      )
      AND (r.provider_message_id IS NULL OR r.error_code='soft_bounce')
      AND c.email_validation_status='valid'
      AND c.email_validated_at>now()-interval '24 hours'
      AND lower(c.email)=lower(r.recipient_email)
      AND c.consent_status='granted'
      AND c.unsubscribed_at IS NULL
      AND c.archived_at IS NULL
      AND c.deleted_at IS NULL
      AND NOT EXISTS(
        SELECT 1 FROM public.email_suppressions s
        WHERE s.organization_id=p_org AND lower(s.email)=lower(r.recipient_email)
      )
      AND (
        r.error_code<>'sending_domain_not_verified'
        OR EXISTS(
          SELECT 1
          FROM public.charis_direct_messages m
          JOIN public.sender_identities si
            ON si.organization_id=m.organization_id AND si.is_active IS TRUE
          JOIN public.sending_domains sd
            ON sd.id=si.domain_id AND sd.organization_id=m.organization_id
          WHERE m.id=p_message AND m.organization_id=p_org
            AND m.preferred_provider=sd.provider
            AND sd.verification_status='verified'
            AND sd.charis_connected IS TRUE
            AND lower(split_part(si.from_email,'@',2))=lower(sd.domain)
        )
      )
      AND (p_recipient_ids IS NULL OR r.id=ANY(p_recipient_ids))
  ) INTO v_has_eligible;
  IF NOT v_has_eligible THEN RETURN 0; END IF;

  IF v_status='completed' THEN
    UPDATE public.charis_direct_messages
    SET status='queued',updated_at=now()
    WHERE id=p_message AND organization_id=p_org AND status='completed';
  END IF;

  WITH eligible AS (
    SELECT r.id,r.error_code
    FROM public.charis_direct_recipients r
    JOIN public.contacts c
      ON c.id=r.contact_id AND c.organization_id=p_org
    WHERE r.organization_id=p_org AND r.message_id=p_message
      AND r.status='failed'
      AND r.retry_attempts<5
      AND r.error_code IN (
        'preparation_failed','sender_preparation_failed','provider_rate_limit',
        'provider_http_429','soft_bounce','email_domain_validation_unknown',
        'sending_domain_not_verified'
      )
      AND (r.provider_message_id IS NULL OR r.error_code='soft_bounce')
      AND c.email_validation_status='valid'
      AND c.email_validated_at>now()-interval '24 hours'
      AND lower(c.email)=lower(r.recipient_email)
      AND c.consent_status='granted'
      AND c.unsubscribed_at IS NULL
      AND c.archived_at IS NULL
      AND c.deleted_at IS NULL
      AND NOT EXISTS(
        SELECT 1 FROM public.email_suppressions s
        WHERE s.organization_id=p_org AND lower(s.email)=lower(r.recipient_email)
      )
      AND (
        r.error_code<>'sending_domain_not_verified'
        OR EXISTS(
          SELECT 1
          FROM public.charis_direct_messages m
          JOIN public.sender_identities si
            ON si.organization_id=m.organization_id AND si.is_active IS TRUE
          JOIN public.sending_domains sd
            ON sd.id=si.domain_id AND sd.organization_id=m.organization_id
          WHERE m.id=p_message AND m.organization_id=p_org
            AND m.preferred_provider=sd.provider
            AND sd.verification_status='verified'
            AND sd.charis_connected IS TRUE
            AND lower(split_part(si.from_email,'@',2))=lower(sd.domain)
        )
      )
      AND (p_recipient_ids IS NULL OR r.id=ANY(p_recipient_ids))
    ORDER BY r.updated_at,r.id
    LIMIT 100
    FOR UPDATE OF r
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

REVOKE ALL ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid)
  TO service_role;

COMMIT;
NOTIFY pgrst,'reload schema';
