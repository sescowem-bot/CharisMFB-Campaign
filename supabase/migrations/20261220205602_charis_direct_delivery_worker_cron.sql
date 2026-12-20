-- Automatically process eligible Charis email campaigns every minute.
-- The worker enforces production enablement, organisation scope, scheduled_at,
-- queued/sending state, atomic recipient claims, provider limits and uncertain-result safety.
DO $migration$
DECLARE
  existing_job bigint;
BEGIN
  SELECT jobid INTO existing_job
  FROM cron.job
  WHERE jobname = 'charis-direct-delivery-worker';

  IF existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job);
  END IF;

  PERFORM cron.schedule(
    'charis-direct-delivery-worker',
    '* * * * *',
    $command$
      SELECT net.http_post(
        url := 'https://charismfbcampaign.vercel.app/api/worker/delivery',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (
            SELECT decrypted_secret
            FROM vault.decrypted_secrets
            WHERE name = 'charis_delivery_worker_secret'
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      ) AS request_id;
    $command$
  );
END
$migration$;
