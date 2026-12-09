-- 102: Deduplicate and filter campaign audiences instead of rejecting the entire send.
-- Hard and soft SendByte bounces are permanently suppressed from future campaigns.
-- Deleting a saved group removes only its membership links, never customer master records.
BEGIN;

CREATE OR REPLACE FUNCTION public.charis_direct_create(
 p_org uuid,p_key uuid,p_title text,p_subject text,p_body text,p_purpose text,p_product text,
 p_channel text,p_audience text,p_contact_ids uuid[],p_list uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_id uuid;v_user uuid:=auth.uid();v_max integer;v_daily integer;
 v_approve boolean;v_email boolean;v_sms boolean;v_count integer;v_requested integer;
BEGIN
 IF NOT public.charis_direct_can_send(p_org) THEN
  RAISE EXCEPTION 'Your staff account cannot send customer communications';
 END IF;

 SELECT approval_required,email_enabled,sms_enabled,max_recipients,daily_recipient_limit
 INTO v_approve,v_email,v_sms,v_max,v_daily
 FROM public.charis_direct_settings WHERE organization_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'Communication settings are unavailable'; END IF;
 v_max:=greatest(1,least(coalesce(v_max,1),10000));
 v_daily:=greatest(1,least(coalesce(v_daily,10000),10000));

 SELECT id INTO v_id FROM public.charis_direct_messages
 WHERE organization_id=p_org AND idempotency_key=p_key;
 IF FOUND THEN RETURN v_id; END IF;

 IF p_channel NOT IN ('email','sms') OR (p_channel='email' AND NOT v_email)
   OR (p_channel='sms' AND NOT v_sms) THEN
  RAISE EXCEPTION 'This communication channel is unavailable';
 END IF;
 IF p_purpose NOT IN ('service_notice','account_update','general_notice') THEN
  RAISE EXCEPTION 'Use the separate opted-in Marketing workflow for promotions';
 END IF;
 IF p_product NOT IN ('general','savings','current','fixed_deposit','loans','mobile_app','other') THEN
  RAISE EXCEPTION 'Invalid product';
 END IF;
 IF p_audience NOT IN ('selected','list','all')
   OR length(btrim(coalesce(p_title,''))) NOT BETWEEN 2 AND 120
   OR length(btrim(coalesce(p_subject,''))) NOT BETWEEN 3 AND 180
   OR length(btrim(coalesce(p_body,''))) NOT BETWEEN 10 AND 2000 THEN
  RAISE EXCEPTION 'Complete the message and recipients';
 END IF;
 IF p_channel='sms' AND length(p_body)>480 THEN
  RAISE EXCEPTION 'SMS must be 480 characters or fewer';
 END IF;

 IF p_audience='selected' THEN
  SELECT count(DISTINCT x)::integer INTO v_requested FROM unnest(coalesce(p_contact_ids,'{}'::uuid[])) x;
  IF coalesce(v_requested,0)=0 THEN RAISE EXCEPTION 'Select at least one customer'; END IF;
  IF v_requested>v_max THEN
   RAISE EXCEPTION 'You selected % customers, but the current campaign limit is %. Increase the limit in Communication Settings or select fewer customers.',v_requested,v_max;
  END IF;
 END IF;
 IF p_audience IN ('all','list') AND NOT public.charis_is_bankwide(p_org) THEN
  RAISE EXCEPTION 'Only bank-wide staff can send to lists or all customers';
 END IF;
 IF p_audience='list' AND (p_list IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.contact_lists WHERE organization_id=p_org AND id=p_list
 )) THEN RAISE EXCEPTION 'Choose a valid saved group'; END IF;

 -- Count only usable, non-suppressed, unique addresses. Duplicate records are
 -- collapsed deterministically (oldest contact record wins); bad/missing addresses
 -- and bounced/blocked/unsubscribed addresses are held back, not a campaign-wide error.
 WITH candidates AS (
  SELECT c.id,c.email,c.phone,c.created_at,
   CASE WHEN p_channel='email' THEN lower(btrim(coalesce(c.email,'')))
    ELSE regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') END AS address_key
  FROM public.contacts c
  WHERE c.organization_id=p_org AND c.archived_at IS NULL
   AND public.charis_can_view_customer(p_org,c.id)
   AND ((p_audience='selected' AND c.id=ANY(coalesce(p_contact_ids,'{}'::uuid[])))
     OR (p_audience='list' AND EXISTS(
       SELECT 1 FROM public.contact_list_members lm
       WHERE lm.organization_id=p_org AND lm.list_id=p_list AND lm.contact_id=c.id))
     OR p_audience='all')
   AND CASE WHEN p_channel='email'
     THEN btrim(coalesce(c.email,'')) ~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     ELSE regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') ~ '^(234|0)[789][0-9]{9}$' END
   AND (p_channel<>'email' OR NOT EXISTS(
     SELECT 1 FROM public.email_suppressions es
     WHERE es.organization_id=p_org AND lower(btrim(es.email))=lower(btrim(c.email))))
 ), ranked AS (
  SELECT id,email,phone,address_key,
   row_number() OVER(PARTITION BY address_key ORDER BY created_at,id) AS rn
  FROM candidates
 )
 SELECT count(*)::integer INTO v_count FROM ranked WHERE rn=1;

 IF coalesce(v_count,0)=0 THEN
  RAISE EXCEPTION 'No eligible recipients remain. Check that the selected customers have valid email addresses and are not bounced, blocked or unsubscribed.';
 END IF;
 IF v_count>v_max THEN
  RAISE EXCEPTION 'This audience contains % unique eligible recipients, above your campaign limit of %. Change the limit in Communication Settings or choose a smaller audience.',v_count,v_max;
 END IF;

 -- Reserve the configured daily quota atomically across concurrent submissions.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':direct_daily_082',0));
 IF (SELECT coalesce(sum(recipient_count),0) FROM public.charis_direct_messages
   WHERE organization_id=p_org
    AND created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')+v_count>v_daily THEN
  RAISE EXCEPTION 'The configured daily sending limit of % recipients has been reached. Contact your administrator to adjust the limit.',v_daily;
 END IF;

 -- Prevent accidental double-clicks, while the idempotency key safely handles retries.
 PERFORM 1 FROM public.charis_direct_messages m
 WHERE m.organization_id=p_org AND m.created_by=v_user AND m.channel=p_channel
  AND m.subject=btrim(p_subject) AND m.body=btrim(p_body)
  AND m.created_at>now()-interval '30 seconds' LIMIT 1;
 IF FOUND THEN
  RAISE EXCEPTION 'This message was recently submitted. Check delivery history before sending again';
 END IF;

 INSERT INTO public.charis_direct_messages(
  organization_id,idempotency_key,title,subject,body,channel,purpose,product,
  audience_type,status,recipient_count,created_by
 ) VALUES(
  p_org,p_key,btrim(p_title),btrim(p_subject),btrim(p_body),p_channel,p_purpose,p_product,
  p_audience,CASE WHEN v_approve THEN 'pending_approval' ELSE 'queued' END,v_count,v_user
 ) ON CONFLICT(organization_id,idempotency_key) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  SELECT id INTO v_id FROM public.charis_direct_messages
  WHERE organization_id=p_org AND idempotency_key=p_key;
  RETURN v_id;
 END IF;

 WITH candidates AS (
  SELECT c.id,c.email,c.phone,c.created_at,
   CASE WHEN p_channel='email' THEN lower(btrim(coalesce(c.email,'')))
    ELSE regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') END AS address_key
  FROM public.contacts c
  WHERE c.organization_id=p_org AND c.archived_at IS NULL
   AND public.charis_can_view_customer(p_org,c.id)
   AND ((p_audience='selected' AND c.id=ANY(coalesce(p_contact_ids,'{}'::uuid[])))
     OR (p_audience='list' AND EXISTS(
       SELECT 1 FROM public.contact_list_members lm
       WHERE lm.organization_id=p_org AND lm.list_id=p_list AND lm.contact_id=c.id))
     OR p_audience='all')
   AND CASE WHEN p_channel='email'
     THEN btrim(coalesce(c.email,'')) ~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     ELSE regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') ~ '^(234|0)[789][0-9]{9}$' END
   AND (p_channel<>'email' OR NOT EXISTS(
     SELECT 1 FROM public.email_suppressions es
     WHERE es.organization_id=p_org AND lower(btrim(es.email))=lower(btrim(c.email))))
 ), ranked AS (
  SELECT id,email,phone,
   row_number() OVER(PARTITION BY address_key ORDER BY created_at,id) AS rn
  FROM candidates
 )
 INSERT INTO public.charis_direct_recipients(
  organization_id,message_id,contact_id,recipient_email,recipient_phone
 )
 SELECT p_org,v_id,id,
  CASE WHEN p_channel='email' THEN lower(btrim(email)) ELSE NULL END,
  CASE WHEN p_channel='sms' THEN phone ELSE NULL END
 FROM ranked WHERE rn=1;

 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 VALUES(p_org,v_user,'direct.message_created','direct_message',v_id::text,
  jsonb_build_object('channel',p_channel,'purpose',p_purpose,'recipients',v_count,
   'approval_required',v_approve,'duplicates_and_ineligible_held_back',true));
 RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.charis_direct_create(uuid,uuid,text,text,text,text,text,text,text,uuid[],uuid)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_create(uuid,uuid,text,text,text,text,text,text,text,uuid[],uuid)
 TO authenticated;

-- A hard OR soft SendByte bounce is terminal for this address. Existing soft-bounce
-- retry paths remain available to other providers, but SendByte bounced addresses
-- are now placed on the bank suppression list and never requeued.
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
 IF p_provider='sendbyte' THEN
  UPDATE public.charis_direct_recipients
  SET status='bounced',error_code='bounce',updated_at=now()
  WHERE id=v_rec.id AND status NOT IN ('bounced','complained','blocked','unsubscribed');
  INSERT INTO public.email_suppressions(organization_id,email,reason)
  SELECT v_rec.organization_id,lower(btrim(v_rec.recipient_email)),'bounce'
  WHERE nullif(btrim(v_rec.recipient_email),'') IS NOT NULL
  ON CONFLICT(organization_id,email) DO UPDATE SET reason='bounce';
 ELSE
  UPDATE public.charis_direct_recipients
  SET status='failed',error_code='soft_bounce',updated_at=now()
  WHERE id=v_rec.id AND status IN ('accepted','unknown');
 END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.charis_direct_event_093(text,text,text,text,timestamptz)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_event_093(text,text,text,text,timestamptz)
 TO service_role;

-- Backfill previously recorded hard and soft bounces into the permanent suppression list.
INSERT INTO public.email_suppressions(organization_id,email,reason)
SELECT DISTINCT r.organization_id,lower(btrim(r.recipient_email)),'bounce'
FROM public.charis_direct_recipients r
WHERE r.status='bounced' AND nullif(btrim(r.recipient_email),'') IS NOT NULL
ON CONFLICT(organization_id,email) DO UPDATE SET reason='bounce';

INSERT INTO public.email_suppressions(organization_id,email,reason)
SELECT DISTINCT r.organization_id,lower(btrim(r.recipient_email)),'bounce'
FROM public.charis_direct_recipients r
JOIN public.charis_direct_delivery_events_060 e ON e.recipient_id=r.id
WHERE e.provider='sendbyte' AND e.event_type IN ('bounce','soft_bounce')
 AND nullif(btrim(r.recipient_email),'') IS NOT NULL
ON CONFLICT(organization_id,email) DO UPDATE SET reason='bounce';

-- Convert previously recorded SendByte soft bounces into permanent bounces.
UPDATE public.charis_direct_recipients r
SET status='bounced',error_code='bounce',updated_at=now()
WHERE r.provider='sendbyte' AND r.error_code='soft_bounce'
  AND r.status IN ('failed','accepted','unknown');

-- A bounced SendByte recipient is never eligible for the retry action.
CREATE OR REPLACE FUNCTION public.charis_direct_requeue_093(
 p_org uuid,p_message uuid,p_recipient_ids uuid[],p_actor uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_count integer;v_status text;v_has_eligible boolean;
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Server worker only'; END IF;
 IF p_org IS NULL OR p_message IS NULL OR p_actor IS NULL
  OR (p_recipient_ids IS NOT NULL AND cardinality(p_recipient_ids) NOT BETWEEN 1 AND 100) THEN
  RAISE EXCEPTION 'Invalid retry request';
 END IF;
 SELECT m.status INTO v_status FROM public.charis_direct_messages m
 WHERE m.id=p_message AND m.organization_id=p_org AND m.channel='email' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found'; END IF;
 IF v_status NOT IN ('queued','sending','completed') THEN
  RAISE EXCEPTION 'Campaign is not eligible for retry';
 END IF;
 IF v_status='completed' AND EXISTS(
  SELECT 1 FROM public.charis_direct_recipients r
  WHERE r.organization_id=p_org AND r.message_id=p_message AND r.status IN ('sending','unknown')
 ) THEN RAISE EXCEPTION 'Provider outcome is still unresolved; reconcile before retrying'; END IF;

 SELECT EXISTS(
  SELECT 1 FROM public.charis_direct_recipients r
  WHERE r.organization_id=p_org AND r.message_id=p_message
   AND r.status='failed' AND r.retry_attempts<5
   AND r.error_code IN ('preparation_failed','sender_preparation_failed','provider_rate_limit',
    'provider_http_429','email_domain_validation_unknown','soft_bounce')
   AND (r.provider_message_id IS NULL OR (r.error_code='soft_bounce' AND r.provider IS DISTINCT FROM 'sendbyte'))
   AND (r.error_code<>'soft_bounce' OR r.provider IS DISTINCT FROM 'sendbyte')
   AND (r.error_code<>'email_domain_validation_unknown' OR EXISTS(
    SELECT 1 FROM public.contacts c WHERE c.id=r.contact_id AND c.organization_id=p_org
     AND c.email_validation_status='valid' AND c.email_validated_at>now()-interval '24 hours'
     AND lower(c.email)=lower(r.recipient_email)))
   AND (p_recipient_ids IS NULL OR r.id=ANY(p_recipient_ids))
 ) INTO v_has_eligible;
 IF NOT v_has_eligible THEN RETURN 0; END IF;

 IF v_status='completed' THEN
  UPDATE public.charis_direct_messages SET status='queued',updated_at=now()
  WHERE id=p_message AND organization_id=p_org AND status='completed';
 END IF;

 WITH eligible AS (
  SELECT r.id,r.error_code FROM public.charis_direct_recipients r
  WHERE r.organization_id=p_org AND r.message_id=p_message
   AND r.status='failed' AND r.retry_attempts<5
   AND r.error_code IN ('preparation_failed','sender_preparation_failed','provider_rate_limit',
    'provider_http_429','email_domain_validation_unknown','soft_bounce')
   AND (r.provider_message_id IS NULL OR (r.error_code='soft_bounce' AND r.provider IS DISTINCT FROM 'sendbyte'))
   AND (r.error_code<>'soft_bounce' OR r.provider IS DISTINCT FROM 'sendbyte')
   AND (r.error_code<>'email_domain_validation_unknown' OR EXISTS(
    SELECT 1 FROM public.contacts c WHERE c.id=r.contact_id AND c.organization_id=p_org
     AND c.email_validation_status='valid' AND c.email_validated_at>now()-interval '24 hours'
     AND lower(c.email)=lower(r.recipient_email)))
   AND (p_recipient_ids IS NULL OR r.id=ANY(p_recipient_ids))
  ORDER BY r.updated_at,r.id LIMIT 100 FOR UPDATE
 ), logged AS (
  INSERT INTO public.charis_direct_retry_events_093(
   organization_id,message_id,recipient_id,actor_id,previous_error,previous_provider_message_id
  )
  SELECT p_org,p_message,e.id,p_actor,e.error_code,r.provider_message_id
  FROM eligible e JOIN public.charis_direct_recipients r ON r.id=e.id
  RETURNING recipient_id
 )
 UPDATE public.charis_direct_recipients r
 SET status='pending',retry_attempts=retry_attempts+1,last_retry_at=now(),
  last_retry_by=p_actor,provider=NULL,provider_message_id=NULL,error_code=NULL,updated_at=now()
 WHERE r.id IN (SELECT recipient_id FROM logged);
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_direct_requeue_093(uuid,uuid,uuid[],uuid)
 TO service_role;

-- Saved group deletion removes only group membership links. Customer profiles and
-- campaign history remain in place; staff can archive/delete eligible contacts separately.
CREATE OR REPLACE FUNCTION public.charis_contact_list_delete_102(
 p_org uuid,p_list uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_name text;
BEGIN
 IF NOT public.can_manage_contacts(p_org) THEN
  RAISE EXCEPTION 'Not authorised to manage customer groups';
 END IF;
 SELECT name INTO v_name FROM public.contact_lists
 WHERE organization_id=p_org AND id=p_list FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Customer group not found'; END IF;

 DELETE FROM public.contact_list_members
 WHERE organization_id=p_org AND list_id=p_list;
 DELETE FROM public.contact_lists
 WHERE organization_id=p_org AND id=p_list;

 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 VALUES(p_org,auth.uid(),'contact_list.deleted','contact_list',p_list::text,
  jsonb_build_object('name',v_name,'memberships_removed',true));
END;
$$;
REVOKE ALL ON FUNCTION public.charis_contact_list_delete_102(uuid,uuid)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_contact_list_delete_102(uuid,uuid)
 TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
