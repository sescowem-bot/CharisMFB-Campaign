-- Tighten RPC exposure for trigger-only helpers and make the pure role helper search-path safe.
-- Existing trigger behaviour and all customer/campaign records remain unchanged.
BEGIN;

CREATE OR REPLACE FUNCTION public.charis_base_role_permission(p_role text, p_key text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path=''
AS $function$
 SELECT CASE
  WHEN p_role='company_admin' THEN true
  WHEN p_role='manager' THEN p_key=ANY(ARRAY['customers.view','customers.manage','campaigns.view','campaigns.create','campaigns.send','templates.manage','reports.view','reminders.view','reminders.manage'])
  WHEN p_role='campaign_lead' THEN p_key=ANY(ARRAY['customers.view','campaigns.view','campaigns.create','campaigns.approve','campaigns.send','templates.manage','reports.view'])
  WHEN p_role='designer' THEN p_key=ANY(ARRAY['campaigns.view','campaigns.create','templates.manage'])
  WHEN p_role='approver' THEN p_key=ANY(ARRAY['campaigns.view','campaigns.approve','reports.view'])
  WHEN p_role='analyst' THEN p_key=ANY(ARRAY['campaigns.view','reports.view'])
  WHEN p_role='viewer' THEN p_key=ANY(ARRAY['campaigns.view'])
  ELSE false
 END;
$function$;

-- These are trigger handlers, not user-callable RPC endpoints.
-- PostgreSQL checks EXECUTE when a trigger is created; revoking client RPC
-- privileges does not stop an already-installed trigger from firing.
REVOKE ALL ON FUNCTION public.charis_archive_suppressed_contact_104() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.charis_resend_disallow_worker_replay() FROM PUBLIC, anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
