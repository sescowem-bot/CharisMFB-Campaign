-- 108: Run the Charis campaign delivery worker from Supabase Cron.
-- The worker credential is stored in Supabase Vault and in the production
-- EMAIL_WORKER_SECRET environment variable; it is never committed to source.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $schedule$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname='charis_campaign_delivery_worker'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'charis_campaign_delivery_worker',
    '* * * * *',
    $command$
      SELECT public.http_post(
        url := 'https://charismfbcampaign.vercel.app/api/worker/delivery',
        body := '{}'::jsonb,
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'Authorization','Bearer ' || (
            SELECT decrypted_secret
            FROM vault.decrypted_secrets
            WHERE name='charis_delivery_worker_secret'
          )
        ),
        timeout_milliseconds := 120000
      );
    $command$
  );
END;
$schedule$;

COMMIT;
