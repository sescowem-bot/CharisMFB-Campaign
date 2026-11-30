-- Charis 096: accurate click-event totals and useful failure reasons for management reports.
-- Additive read-only reporting function. No campaign, recipient or contact records are changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.charis_campaign_report_detail_096(
  p_org uuid,
  p_from timestamptz,
  p_until timestamptz,
  p_run uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE
  v_engagement jsonb;
  v_failures jsonb;
BEGIN
  IF NOT (public.is_organization_member(p_org) OR public.is_platform_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_org IS NULL OR p_from IS NULL OR p_until IS NULL
     OR p_until <= p_from OR p_until-p_from > interval '366 days' THEN
    RAISE EXCEPTION 'Invalid report range';
  END IF;

  WITH events AS (
    SELECT
      'direct:' || r.id::text AS recipient_key,
      e.event_type,
      e.id::text AS event_key
    FROM public.charis_direct_messages m
    JOIN public.charis_direct_recipients r
      ON r.message_id=m.id AND r.organization_id=m.organization_id
    JOIN public.charis_direct_delivery_events_060 e
      ON e.recipient_id=r.id
    WHERE m.organization_id=p_org
      AND m.channel='email'
      AND m.created_at>=p_from AND m.created_at<p_until
      AND (p_run IS NULL OR m.id=p_run)
      AND e.event_type IN ('opened','clicked')

    UNION ALL

    SELECT
      'legacy:' || d.id::text,
      e.event_type,
      e.id::text
    FROM public.campaign_runs cr
    JOIN public.email_deliveries d
      ON d.run_id=cr.id AND d.organization_id=cr.organization_id
    JOIN public.email_delivery_events e
      ON e.delivery_id=d.id
    WHERE cr.organization_id=p_org
      AND cr.created_at>=p_from AND cr.created_at<p_until
      AND (p_run IS NULL OR cr.id=p_run)
      AND e.event_type IN ('opened','clicked')
  )
  SELECT jsonb_build_object(
    'open_events',count(*) FILTER (WHERE event_type='opened'),
    'unique_openers',count(DISTINCT recipient_key) FILTER (WHERE event_type='opened'),
    'click_events',count(*) FILTER (WHERE event_type='clicked'),
    'unique_clickers',count(DISTINCT recipient_key) FILTER (WHERE event_type='clicked')
  )
  INTO v_engagement
  FROM events;

  WITH failures AS (
    SELECT
      CASE WHEN r.status='bounced' THEN 'Bounced' ELSE 'Failed' END AS outcome,
      coalesce(nullif(trim(r.error_code),''),'No reason recorded') AS reason,
      count(*)::integer AS total
    FROM public.charis_direct_messages m
    JOIN public.charis_direct_recipients r
      ON r.message_id=m.id AND r.organization_id=m.organization_id
    WHERE m.organization_id=p_org
      AND m.channel='email'
      AND m.created_at>=p_from AND m.created_at<p_until
      AND (p_run IS NULL OR m.id=p_run)
      AND r.status IN ('failed','bounced')
    GROUP BY 1,2

    UNION ALL

    SELECT
      CASE WHEN d.status='bounced' THEN 'Bounced' ELSE 'Failed' END,
      coalesce(nullif(trim(d.reason),''),'No reason recorded'),
      count(*)::integer
    FROM public.campaign_runs cr
    JOIN public.email_deliveries d
      ON d.run_id=cr.id AND d.organization_id=cr.organization_id
    WHERE cr.organization_id=p_org
      AND cr.created_at>=p_from AND cr.created_at<p_until
      AND (p_run IS NULL OR cr.id=p_run)
      AND d.status IN ('failed','bounced')
    GROUP BY 1,2
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'outcome',outcome,'reason',reason,'count',total
  ) ORDER BY outcome, total DESC, reason),'[]'::jsonb)
  INTO v_failures
  FROM failures;

  RETURN jsonb_build_object(
    'engagement',coalesce(v_engagement,'{}'::jsonb),
    'failure_reasons',coalesce(v_failures,'[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.charis_campaign_report_detail_096(uuid,timestamptz,timestamptz,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charis_campaign_report_detail_096(uuid,timestamptz,timestamptz,uuid)
  TO authenticated,service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
