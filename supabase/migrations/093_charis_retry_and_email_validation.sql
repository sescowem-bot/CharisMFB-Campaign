-- 093: Safe recipient retries and email-address domain validation.
-- Additive only. Existing customer contacts, campaigns and delivery outcomes remain intact.
BEGIN;

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS email_validation_status text NOT NULL DEFAULT 'not_checked',
  ADD COLUMN IF NOT EXISTS email_validation_reason text,
  ADD COLUMN IF NOT EXISTS email_validated_at timestamptz;
ALTER TABLE public.contacts
  DROP CONSTRAINT IF EXISTS contacts_email_validation_status_093_check;
ALTER TABLE public.contacts
  ADD CONSTRAINT contacts_email_validation_status_093_check
  CHECK (email_validation_status IN ('not_checked','valid','invalid','unknown'));

ALTER TABLE public.charis_direct_recipients
  ADD COLUMN IF NOT EXISTS retry_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_retry_by uuid REFERENCES auth.users(id);
ALTER TABLE public.charis_direct_recipients
  DROP CONSTRAINT IF EXISTS charis_direct_recipients_retry_attempts_093_check;
ALTER TABLE public.charis_direct_recipients
  ADD CONSTRAINT charis_direct_recipients_retry_attempts_093_check
  CHECK (retry_attempts BETWEEN 0 AND 5);

CREATE TABLE IF NOT EXISTS public.charis_direct_retry_events_093 (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.charis_direct_messages(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.charis_direct_recipients(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  previous_error text,
  previous_provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS charis_direct_retry_events_093_message_idx
  ON public.charis_direct_retry_events_093(organization_id,message_id,created_at DESC);
ALTER TABLE public.charis_direct_retry_events_093 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.charis_direct_retry_events_093 FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.charis_direct_retry_events_093 TO service_role;
GRANT USAGE,SELECT ON SEQUENCE public.charis_direct_retry_events_093_id_seq TO service_role;

-- Only definitively failed requests with no provider message ID can be retried.
-- Accepted/unknown requests and permanent email errors are deliberately excluded.
CREATE OR REPLACE FUNCTION public.charis_direct_requeue_093(
  p_org uuid,
  p_message uuid,
  p_recipient_ids uuid[],
  p_actor uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
        'preparation_failed','sender_preparation_failed','provider_rate_limit','provider_http_429','soft_bounce'
      )
      AND (r.provider_message_id IS NULL OR r.error_code='soft_bounce')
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
$$;
REVOKE ALL ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid) TO service_role;

-- Dedicated claim function can target one explicitly retried recipient.
-- It retains the original delivery-batch ordering and SKIP LOCKED safety.
CREATE OR REPLACE FUNCTION public.charis_direct_claim_093(
  p_org uuid DEFAULT NULL,
  p_message uuid DEFAULT NULL,
  p_recipient uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Server worker only'; END IF;
  SELECT r.id INTO v_id
  FROM public.charis_direct_recipients r
  JOIN public.charis_direct_messages m
    ON m.id=r.message_id AND m.organization_id=r.organization_id
  WHERE r.status='pending'
    AND m.status IN ('queued','sending')
    AND (m.scheduled_at IS NULL OR m.scheduled_at<=now())
    AND (p_org IS NULL OR m.organization_id=p_org)
    AND (p_message IS NULL OR m.id=p_message)
    AND (p_recipient IS NULL OR r.id=p_recipient)
    AND NOT EXISTS (
      SELECT 1 FROM public.charis_direct_recipients prior
      WHERE prior.organization_id=r.organization_id
        AND prior.message_id=r.message_id
        AND r.delivery_batch IS NOT NULL
        AND prior.delivery_batch IS NOT NULL
        AND prior.delivery_batch<r.delivery_batch
        AND prior.status IN ('pending','sending')
    )
  ORDER BY r.created_at,r.id
  FOR UPDATE OF r SKIP LOCKED
  LIMIT 1;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.charis_direct_recipients SET status='sending',updated_at=now() WHERE id=v_id;
  UPDATE public.charis_direct_messages
    SET status='sending',updated_at=now()
    WHERE id=(SELECT message_id FROM public.charis_direct_recipients WHERE id=v_id)
      AND status='queued';
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.charis_direct_claim_093(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_claim_093(uuid,uuid,uuid) TO service_role;


-- Preserve SendByte soft bounces without treating them as permanent hard bounces.
ALTER TABLE public.charis_direct_delivery_events_060
  DROP CONSTRAINT IF EXISTS charis_direct_delivery_events_060_event_type_check;
ALTER TABLE public.charis_direct_delivery_events_060
  ADD CONSTRAINT charis_direct_delivery_events_060_event_type_check
  CHECK (event_type IN ('accepted','delivered','failed','bounce','soft_bounce','complaint','blocked','unsubscribe','delayed','opened','clicked'));

CREATE OR REPLACE FUNCTION public.charis_direct_event_093(
  p_provider text,p_key text,p_message text,p_type text,p_time timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_message text;v_rec public.charis_direct_recipients;v_event bigint;
BEGIN
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Service role only'; END IF;
  IF p_type<>'soft_bounce' THEN
    PERFORM public.charis_direct_event_060(p_provider,p_key,p_message,p_type,p_time);
    RETURN;
  END IF;
  IF p_provider NOT IN ('sendbyte','resend','brevo')
     OR p_key IS NULL OR length(p_key) NOT BETWEEN 1 AND 200
     OR p_message IS NULL OR length(p_message) NOT BETWEEN 1 AND 300
     OR p_time IS NULL OR p_time>now()+interval '1 day' THEN
    RAISE EXCEPTION 'Invalid verified provider event';
  END IF;
  v_message:=trim(both '<>' from p_message);
  INSERT INTO public.charis_direct_delivery_events_060(
    provider,event_key,provider_message_id,event_type,occurred_at
  ) VALUES(p_provider,p_key,v_message,'soft_bounce',p_time)
  ON CONFLICT(provider,event_key) DO NOTHING;
  SELECT r.* INTO v_rec FROM public.charis_direct_recipients r
  WHERE r.provider=p_provider AND r.provider_message_id=v_message
  ORDER BY r.created_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT e.id INTO v_event FROM public.charis_direct_delivery_events_060 e
  WHERE e.provider=p_provider AND e.event_key=p_key
    AND e.provider_message_id=v_message AND e.event_type='soft_bounce';
  IF v_event IS NULL THEN RETURN; END IF;
  UPDATE public.charis_direct_delivery_events_060 SET recipient_id=v_rec.id
  WHERE id=v_event AND (recipient_id IS NULL OR recipient_id=v_rec.id);
  UPDATE public.charis_direct_recipients
  SET status='failed',error_code='soft_bounce',updated_at=now()
  WHERE id=v_rec.id AND status IN ('accepted','unknown');
END;
$function$;
REVOKE ALL ON FUNCTION public.charis_direct_event_093(text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_event_093(text,text,text,text,timestamptz) TO service_role;

-- Staff-authorized batch update for syntax/MX validation results.
CREATE OR REPLACE FUNCTION public.charis_contact_email_validation_batch_093(
  p_org uuid,
  p_items jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_organization_member(p_org) OR public.is_platform_super_admin()
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_org IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>500 THEN
    RAISE EXCEPTION 'Invalid email validation batch';
  END IF;
  WITH items AS (
    SELECT lower(btrim(x.email)) email,x.status,x.reason,x.validated_at
    FROM jsonb_to_recordset(p_items) AS x(email text,status text,reason text,validated_at timestamptz)
    WHERE x.email IS NOT NULL AND length(x.email)<=254
      AND x.status IN ('valid','invalid','unknown')
  ), updated AS (
    UPDATE public.contacts c
    SET email_validation_status=i.status,
        email_validation_reason=left(i.reason,120),
        email_validated_at=i.validated_at,
        updated_at=now()
    FROM items i
    WHERE c.organization_id=p_org AND lower(c.email)=i.email
    RETURNING c.id
  )
  SELECT count(*)::integer INTO v_count FROM updated;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.charis_contact_email_validation_batch_093(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_contact_email_validation_batch_093(uuid,jsonb) TO authenticated,service_role;

COMMIT;
NOTIFY pgrst,'reload schema';
