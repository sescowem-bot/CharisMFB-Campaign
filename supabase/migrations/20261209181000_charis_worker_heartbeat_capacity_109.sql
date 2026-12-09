-- 109: Allow the worker heartbeat to record the expanded direct-send batch size.
BEGIN;
CREATE OR REPLACE FUNCTION public.charis_worker_heartbeat_060(p_processed integer,p_legacy integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
 IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Service role only'; END IF;
 IF p_processed NOT BETWEEN 0 AND 100 OR p_legacy NOT BETWEEN 0 AND 1000 THEN
  RAISE EXCEPTION 'Invalid heartbeat counts';
 END IF;
 INSERT INTO public.charis_worker_health_060(id,last_success_at,last_direct_processed,last_legacy_processed)
 VALUES(true,now(),p_processed,p_legacy)
 ON CONFLICT(id) DO UPDATE SET last_success_at=excluded.last_success_at,
 last_direct_processed=excluded.last_direct_processed,
 last_legacy_processed=excluded.last_legacy_processed;
END;
$function$;
COMMIT;
