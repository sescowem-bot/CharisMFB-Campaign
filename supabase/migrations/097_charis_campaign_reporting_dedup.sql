-- Charis 097: deduplicate engagement and exception records across the legacy and direct delivery ledgers.
-- Replaces only the read-only reporting function; no customer, campaign or event rows are changed.
BEGIN;
CREATE OR REPLACE FUNCTION public.charis_campaign_report_detail_096(
 p_org uuid,p_from timestamptz,p_until timestamptz,p_run uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_engagement jsonb;v_failures jsonb;
BEGIN
 IF NOT (public.is_organization_member(p_org) OR public.is_platform_super_admin()) THEN RAISE EXCEPTION 'Not authorized'; END IF;
 IF p_org IS NULL OR p_from IS NULL OR p_until IS NULL OR p_until<=p_from OR p_until-p_from>interval '366 days' THEN RAISE EXCEPTION 'Invalid report range'; END IF;
 WITH events_raw AS (
  SELECT e.provider,e.event_key,e.event_type,e.provider_message_id,
   e.provider||':'||e.provider_message_id AS recipient_key,0 AS priority
  FROM public.charis_direct_messages m
  JOIN public.charis_direct_recipients r ON r.message_id=m.id AND r.organization_id=m.organization_id
  JOIN public.charis_direct_delivery_events_060 e ON e.recipient_id=r.id
  WHERE m.organization_id=p_org AND m.channel='email' AND m.created_at>=p_from AND m.created_at<p_until
   AND (p_run IS NULL OR m.id=p_run) AND e.event_type IN ('opened','clicked')
  UNION ALL
  SELECT e.provider,e.event_key,e.event_type,e.provider_message_id,
   e.provider||':'||e.provider_message_id,1
  FROM public.campaign_runs cr
  JOIN public.email_deliveries d ON d.run_id=cr.id AND d.organization_id=cr.organization_id
  JOIN public.email_delivery_events e ON e.delivery_id=d.id
  WHERE cr.organization_id=p_org AND cr.created_at>=p_from AND cr.created_at<p_until
   AND (p_run IS NULL OR cr.id=p_run) AND e.event_type IN ('opened','clicked')
 ), events AS (
  SELECT DISTINCT ON(provider,event_key) provider,event_key,event_type,recipient_key
  FROM events_raw ORDER BY provider,event_key,priority
 )
 SELECT jsonb_build_object(
  'open_events',count(*) FILTER(WHERE event_type='opened'),
  'unique_openers',count(DISTINCT recipient_key) FILTER(WHERE event_type='opened'),
  'click_events',count(*) FILTER(WHERE event_type='clicked'),
  'unique_clickers',count(DISTINCT recipient_key) FILTER(WHERE event_type='clicked')
 ) INTO v_engagement FROM events;

 WITH failures_raw AS (
  SELECT coalesce(r.provider||':'||r.provider_message_id,'direct:'||r.id::text) AS failure_key,
   CASE WHEN r.status='bounced' THEN 'Bounced' ELSE 'Failed' END AS outcome,
   coalesce(nullif(trim(r.error_code),''),'No reason recorded') AS reason,0 AS priority
  FROM public.charis_direct_messages m
  JOIN public.charis_direct_recipients r ON r.message_id=m.id AND r.organization_id=m.organization_id
  WHERE m.organization_id=p_org AND m.channel='email' AND m.created_at>=p_from AND m.created_at<p_until
   AND (p_run IS NULL OR m.id=p_run) AND r.status IN ('failed','bounced')
  UNION ALL
  SELECT coalesce(d.provider||':'||d.provider_message_id,'legacy:'||d.id::text),
   CASE WHEN d.status='bounced' THEN 'Bounced' ELSE 'Failed' END,
   coalesce(nullif(trim(d.reason),''),'No reason recorded'),1
  FROM public.campaign_runs cr
  JOIN public.email_deliveries d ON d.run_id=cr.id AND d.organization_id=cr.organization_id
  WHERE cr.organization_id=p_org AND cr.created_at>=p_from AND cr.created_at<p_until
   AND (p_run IS NULL OR cr.id=p_run) AND d.status IN ('failed','bounced')
 ), failures_dedup AS (
  SELECT DISTINCT ON(failure_key) failure_key,outcome,reason
  FROM failures_raw
  ORDER BY failure_key,
   CASE WHEN reason IN ('No reason recorded','bounce','provider_failed') THEN 1 ELSE 0 END,
   CASE WHEN outcome='Bounced' THEN 0 ELSE 1 END,priority
 ), failures AS (
  SELECT outcome,reason,count(*)::integer AS total
  FROM failures_dedup GROUP BY outcome,reason
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('outcome',outcome,'reason',reason,'count',total)
  ORDER BY outcome,total DESC,reason),'[]'::jsonb) INTO v_failures FROM failures;
 RETURN jsonb_build_object('engagement',coalesce(v_engagement,'{}'::jsonb),'failure_reasons',coalesce(v_failures,'[]'::jsonb));
END;$$;
REVOKE ALL ON FUNCTION public.charis_campaign_report_detail_096(uuid,timestamptz,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_campaign_report_detail_096(uuid,timestamptz,timestamptz,uuid) TO authenticated,service_role;
COMMIT;
NOTIFY pgrst,'reload schema';