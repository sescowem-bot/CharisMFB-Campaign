-- 105: Raise email body capacity and add safe campaign stop controls.
-- In-flight provider requests cannot be recalled; pending recipients are held.
BEGIN;

ALTER TABLE public.charis_direct_messages
 DROP CONSTRAINT IF EXISTS charis_direct_messages_body_check;
ALTER TABLE public.charis_direct_messages
 ADD CONSTRAINT charis_direct_messages_body_check
 CHECK (length(btrim(body)) BETWEEN 10 AND 20000);

CREATE OR REPLACE FUNCTION public.charis_direct_create(p_org uuid, p_key uuid, p_title text, p_subject text, p_body text, p_purpose text, p_product text, p_channel text, p_audience text, p_contact_ids uuid[], p_list uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   OR length(btrim(coalesce(p_body,''))) NOT BETWEEN 10 AND 20000 THEN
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
   AND (p_audience IN ('list','all') OR public.charis_can_view_customer(p_org,c.id))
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
   AND (p_audience IN ('list','all') OR public.charis_can_view_customer(p_org,c.id))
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
$function$


CREATE OR REPLACE FUNCTION public.charis_direct_stop_105(p_org uuid,p_message uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_status text;v_stopped integer;v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR NOT public.charis_direct_can_manage_history(p_org) THEN
  RAISE EXCEPTION 'Not authorised to stop this campaign';
 END IF;
 SELECT status INTO v_status FROM public.charis_direct_messages
 WHERE organization_id=p_org AND id=p_message FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found'; END IF;
 IF v_status NOT IN ('queued','sending') THEN
  RAISE EXCEPTION 'Only queued or sending campaigns can be stopped';
 END IF;
 UPDATE public.charis_direct_messages SET status='cancelled',updated_at=now()
 WHERE organization_id=p_org AND id=p_message AND status IN ('queued','sending');
 UPDATE public.charis_direct_recipients SET status='skipped',error_code='campaign_stopped',updated_at=now()
 WHERE organization_id=p_org AND message_id=p_message AND status='pending';
 GET DIAGNOSTICS v_stopped=ROW_COUNT;
 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 VALUES(p_org,v_actor,'direct.campaign_stopped','direct_message',p_message::text,
  jsonb_build_object('pending_recipients_stopped',v_stopped,'in_flight_may_complete',true));
 RETURN v_stopped;
END;$$;
REVOKE ALL ON FUNCTION public.charis_direct_stop_105(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_stop_105(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.charis_direct_stop_batch_105(p_org uuid,p_message uuid,p_batch smallint)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_status text;v_stopped integer;v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR NOT public.charis_direct_can_manage_history(p_org) THEN
  RAISE EXCEPTION 'Not authorised to stop this delivery batch';
 END IF;
 IF p_batch IS NULL OR p_batch NOT BETWEEN 1 AND 200 THEN
  RAISE EXCEPTION 'Invalid delivery batch';
 END IF;
 SELECT status INTO v_status FROM public.charis_direct_messages
 WHERE organization_id=p_org AND id=p_message AND channel='email' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Email campaign not found'; END IF;
 IF v_status NOT IN ('queued','sending') THEN
  RAISE EXCEPTION 'This campaign is no longer active';
 END IF;
 UPDATE public.charis_direct_recipients SET status='skipped',error_code='batch_stopped',updated_at=now()
 WHERE organization_id=p_org AND message_id=p_message AND delivery_batch=p_batch AND status='pending';
 GET DIAGNOSTICS v_stopped=ROW_COUNT;
 IF v_stopped=0 THEN RAISE EXCEPTION 'No waiting recipients remain in this batch'; END IF;
 INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 VALUES(p_org,v_actor,'direct.campaign_batch_stopped','direct_message',p_message::text,
  jsonb_build_object('batch',p_batch,'pending_recipients_stopped',v_stopped,'in_flight_may_complete',true));
 RETURN v_stopped;
END;$$;
REVOKE ALL ON FUNCTION public.charis_direct_stop_batch_105(uuid,uuid,smallint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_direct_stop_batch_105(uuid,uuid,smallint) TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
