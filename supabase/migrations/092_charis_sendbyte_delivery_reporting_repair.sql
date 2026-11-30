-- 092: Repair SendByte direct delivery events and unify Campaign Centre reporting.
-- Additive and non-destructive: preserves existing campaigns, recipients and provider events.
BEGIN;

-- 060 originally omitted SendByte from the event table constraint even though
-- the event RPC and webhook already accepted it. That made every direct SendByte
-- webhook fail during persistence and caused provider retries.
ALTER TABLE public.charis_direct_delivery_events_060
  DROP CONSTRAINT IF EXISTS charis_direct_delivery_events_060_provider_check;
ALTER TABLE public.charis_direct_delivery_events_060
  ADD CONSTRAINT charis_direct_delivery_events_060_provider_check
  CHECK (provider IN ('sendbyte','resend','brevo'));

-- Keep the legacy analytics implementation intact and wrap it with a combined
-- view that includes Campaign Centre's charis_direct_messages/recipients.
ALTER FUNCTION public.campaign_analytics(uuid,timestamptz,timestamptz,uuid,integer,integer)
  RENAME TO campaign_analytics_legacy_092;

CREATE OR REPLACE FUNCTION public.campaign_analytics(
  p_org uuid,
  p_from timestamptz,
  p_until timestamptz,
  p_run uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_legacy jsonb;
  v_direct_runs jsonb;
  v_direct_totals jsonb;
  v_direct_daily jsonb;
  v_all_runs jsonb;
  v_runs jsonb;
  v_daily jsonb;
  v_totals jsonb;
  v_legacy_totals jsonb;
  v_total_runs integer;
  v_direct_count integer;
  v_is_direct boolean := false;
BEGIN
  IF NOT (public.is_organization_member(p_org) OR public.is_platform_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_org IS NULL OR p_from IS NULL OR p_until IS NULL OR p_until<=p_from
     OR p_until-p_from>interval '366 days'
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN
    RAISE EXCEPTION 'Invalid report range';
  END IF;

  IF p_run IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM public.charis_direct_messages m
      WHERE m.id=p_run AND m.organization_id=p_org
    ) INTO v_is_direct;
  END IF;

  IF v_is_direct THEN
    v_legacy := jsonb_build_object(
      'total_runs',0,
      'totals',jsonb_build_object(
        'recipients',0,'submitted',0,'accepted',0,'delivered',0,'opened',0,'clicked',0,
        'bounced',0,'complained',0,'unsubscribed',0,'failed',0,'unknown',0,
        'skipped',0,'waiting',0,'attempts',0
      ),
      'runs','[]'::jsonb,'daily','[]'::jsonb
    );
  ELSE
    v_legacy := public.campaign_analytics_legacy_092(
      p_org,p_from,p_until,p_run,1000,0
    );
  END IF;
  v_legacy_totals := coalesce(v_legacy->'totals','{}'::jsonb);

  WITH per_message AS (
    SELECT
      m.id,
      m.title AS name,
      coalesce(m.preferred_provider,'unknown') AS provider,
      m.status,
      m.created_at,
      m.scheduled_at,
      count(DISTINCT r.id)::integer AS recipients,
      count(DISTINCT r.id) FILTER (WHERE r.provider_message_id IS NOT NULL)::integer AS submitted,
      count(DISTINCT r.id) FILTER (WHERE r.status='accepted')::integer AS accepted,
      count(DISTINCT r.id) FILTER (WHERE r.status='delivered' OR e.event_type='delivered')::integer AS delivered,
      count(DISTINCT r.id) FILTER (WHERE e.event_type='opened')::integer AS opened,
      count(DISTINCT r.id) FILTER (WHERE e.event_type='clicked')::integer AS clicked,
      count(DISTINCT r.id) FILTER (WHERE r.status='bounced' OR e.event_type='bounce')::integer AS bounced,
      count(DISTINCT r.id) FILTER (WHERE r.status='complained' OR e.event_type='complaint')::integer AS complained,
      count(DISTINCT r.id) FILTER (WHERE r.status='unsubscribed' OR e.event_type='unsubscribe')::integer AS unsubscribed,
      count(DISTINCT r.id) FILTER (WHERE r.status='failed')::integer AS failed,
      count(DISTINCT r.id) FILTER (WHERE r.status='unknown')::integer AS unknown,
      count(DISTINCT r.id) FILTER (WHERE r.status='skipped')::integer AS skipped,
      count(DISTINCT r.id) FILTER (WHERE r.status IN ('pending','sending'))::integer AS waiting,
      count(DISTINCT r.id) FILTER (WHERE r.provider_message_id IS NOT NULL)::integer AS attempts
    FROM public.charis_direct_messages m
    LEFT JOIN public.charis_direct_recipients r
      ON r.message_id=m.id AND r.organization_id=m.organization_id
    LEFT JOIN public.charis_direct_delivery_events_060 e
      ON e.recipient_id=r.id
    WHERE m.organization_id=p_org
      AND m.channel='email'
      AND m.created_at>=p_from AND m.created_at<p_until
      AND (p_run IS NULL OR m.id=p_run)
    GROUP BY m.id,m.title,m.preferred_provider,m.status,m.created_at,m.scheduled_at
  )
  SELECT
    coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'provider',provider,'status',status,
      'created_at',created_at,'scheduled_at',scheduled_at,
      'recipients',recipients,'submitted',submitted,'accepted',accepted,'delivered',delivered,
      'opened',opened,'clicked',clicked,'bounced',bounced,'complained',complained,
      'unsubscribed',unsubscribed,'failed',failed,'unknown',unknown,
      'skipped',skipped,'waiting',waiting,'attempts',attempts
    ) ORDER BY created_at DESC,id DESC),'[]'::jsonb),
    jsonb_build_object(
      'recipients',coalesce(sum(recipients),0),
      'submitted',coalesce(sum(submitted),0),
      'accepted',coalesce(sum(accepted),0),
      'delivered',coalesce(sum(delivered),0),
      'opened',coalesce(sum(opened),0),
      'clicked',coalesce(sum(clicked),0),
      'bounced',coalesce(sum(bounced),0),
      'complained',coalesce(sum(complained),0),
      'unsubscribed',coalesce(sum(unsubscribed),0),
      'failed',coalesce(sum(failed),0),
      'unknown',coalesce(sum(unknown),0),
      'skipped',coalesce(sum(skipped),0),
      'waiting',coalesce(sum(waiting),0),
      'attempts',coalesce(sum(attempts),0)
    ),
    coalesce(jsonb_agg(jsonb_build_object(
      'day',(created_at AT TIME ZONE 'UTC')::date,
      'runs',1,'recipients',recipients,'submitted',submitted,'delivered',delivered
    )),'[]'::jsonb)
  INTO v_direct_runs,v_direct_totals,v_direct_daily
  FROM per_message;

  SELECT count(*)::integer INTO v_direct_count
  FROM public.charis_direct_messages m
  WHERE m.organization_id=p_org AND m.channel='email'
    AND m.created_at>=p_from AND m.created_at<p_until
    AND (p_run IS NULL OR m.id=p_run);

  SELECT coalesce(jsonb_agg(run ORDER BY (run->>'created_at')::timestamptz DESC,run->>'id' DESC),'[]'::jsonb)
  INTO v_all_runs
  FROM (
    SELECT value AS run FROM jsonb_array_elements(coalesce(v_legacy->'runs','[]'::jsonb))
    UNION ALL
    SELECT value AS run FROM jsonb_array_elements(coalesce(v_direct_runs,'[]'::jsonb))
  ) combined;

  SELECT coalesce(jsonb_agg(item ORDER BY ord),'[]'::jsonb)
  INTO v_runs
  FROM (
    SELECT value AS item,ordinality AS ord
    FROM jsonb_array_elements(v_all_runs) WITH ORDINALITY
    WHERE ordinality>p_offset AND ordinality<=p_offset+p_limit
  ) paged;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'day',day,'runs',runs,'recipients',recipients,'submitted',submitted,'delivered',delivered
  ) ORDER BY day),'[]'::jsonb)
  INTO v_daily
  FROM (
    SELECT day,sum(runs)::integer AS runs,sum(recipients)::integer AS recipients,
      sum(submitted)::integer AS submitted,sum(delivered)::integer AS delivered
    FROM (
      SELECT value->>'day' AS day,
        (value->>'runs')::integer AS runs,
        (value->>'recipients')::integer AS recipients,
        (value->>'submitted')::integer AS submitted,
        (value->>'delivered')::integer AS delivered
      FROM jsonb_array_elements(coalesce(v_legacy->'daily','[]'::jsonb))
      UNION ALL
      SELECT value->>'day',
        (value->>'runs')::integer,
        (value->>'recipients')::integer,
        (value->>'submitted')::integer,
        (value->>'delivered')::integer
      FROM jsonb_array_elements(coalesce(v_direct_daily,'[]'::jsonb))
    ) daily_rows
    GROUP BY day
  ) daily_merged;

  v_total_runs := coalesce((v_legacy->>'total_runs')::integer,0)+coalesce(v_direct_count,0);
  v_totals := jsonb_build_object(
    'recipients',coalesce((v_legacy_totals->>'recipients')::integer,0)+(v_direct_totals->>'recipients')::integer,
    'submitted',coalesce((v_legacy_totals->>'submitted')::integer,0)+(v_direct_totals->>'submitted')::integer,
    'accepted',coalesce((v_legacy_totals->>'accepted')::integer,0)+(v_direct_totals->>'accepted')::integer,
    'delivered',coalesce((v_legacy_totals->>'delivered')::integer,0)+(v_direct_totals->>'delivered')::integer,
    'opened',coalesce((v_legacy_totals->>'opened')::integer,0)+(v_direct_totals->>'opened')::integer,
    'clicked',coalesce((v_legacy_totals->>'clicked')::integer,0)+(v_direct_totals->>'clicked')::integer,
    'bounced',coalesce((v_legacy_totals->>'bounced')::integer,0)+(v_direct_totals->>'bounced')::integer,
    'complained',coalesce((v_legacy_totals->>'complained')::integer,0)+(v_direct_totals->>'complained')::integer,
    'unsubscribed',coalesce((v_legacy_totals->>'unsubscribed')::integer,0)+(v_direct_totals->>'unsubscribed')::integer,
    'failed',coalesce((v_legacy_totals->>'failed')::integer,0)+(v_direct_totals->>'failed')::integer,
    'unknown',coalesce((v_legacy_totals->>'unknown')::integer,0)+(v_direct_totals->>'unknown')::integer,
    'skipped',coalesce((v_legacy_totals->>'skipped')::integer,0)+(v_direct_totals->>'skipped')::integer,
    'waiting',coalesce((v_legacy_totals->>'waiting')::integer,0)+(v_direct_totals->>'waiting')::integer,
    'attempts',coalesce((v_legacy_totals->>'attempts')::integer,0)+(v_direct_totals->>'attempts')::integer
  );

  RETURN jsonb_build_object(
    'generated_at',now(),
    'total_runs',v_total_runs,
    'totals',v_totals,
    'runs',v_runs,
    'daily',v_daily
  );
END;
$$;

REVOKE ALL ON FUNCTION public.campaign_analytics_legacy_092(uuid,timestamptz,timestamptz,uuid,integer,integer)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.campaign_analytics(uuid,timestamptz,timestamptz,uuid,integer,integer)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.campaign_analytics(uuid,timestamptz,timestamptz,uuid,integer,integer)
  TO authenticated;

COMMIT;
NOTIFY pgrst,'reload schema';
