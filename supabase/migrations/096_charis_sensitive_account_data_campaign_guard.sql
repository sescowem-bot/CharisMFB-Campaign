-- Charis Migration 096: prevent complete bank account references entering bulk campaign data.
-- Keep only approved account-type metadata in imported campaign contacts. Contact records
-- may retain a last-four reference for support purposes, but complete account numbers are
-- not available as bulk campaign merge fields.
BEGIN;

-- Minimise previously imported account references to a masked last-four value.
UPDATE public.contacts c
SET attributes = (
  SELECT coalesce(jsonb_object_agg(e.key,
    CASE WHEN (e.key LIKE 'account%' OR e.key LIKE 'acct%') AND e.key <> 'account_type'
      THEN to_jsonb(
        CASE WHEN length(regexp_replace(e.value #>> '{}','[^0-9]','','g'))>4
          THEN '•••• ' || right(regexp_replace(e.value #>> '{}','[^0-9]','','g'),4)
          ELSE e.value #>> '{}'
        END
      )
      ELSE e.value
    END
  ),'{}'::jsonb)
  FROM jsonb_each(c.attributes) e
)
WHERE c.attributes IS NOT NULL
  AND jsonb_typeof(c.attributes)='object'
  AND EXISTS (
    SELECT 1 FROM jsonb_each(c.attributes) e
    WHERE (e.key LIKE 'account%' OR e.key LIKE 'acct%')
      AND e.key <> 'account_type'
      AND length(regexp_replace(e.value #>> '{}','[^0-9]','','g'))>4
  );

DO $migration$
DECLARE
  v_oid regprocedure;
  v_def text;
  v_original text;
BEGIN
  v_oid := to_regprocedure('public.charis_save_contact_with_details(uuid,uuid,text,text,text,text,text,text,jsonb)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Migration 021 is required before migration 096';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_original := v_def;
  v_def := replace(
    v_def,
    $old$  IF item.key IN ('account_number','account_no','account_reference') AND
    length(regexp_replace(item.value #>> '{}','[^0-9]','','g'))>4 THEN
   RAISE EXCEPTION 'Store only the last four digits of an account reference'; END IF;$old$,
    $new$  IF (item.key LIKE 'account%' OR item.key LIKE 'acct%') AND item.key <> 'account_type' AND
    length(regexp_replace(item.value #>> '{}','[^0-9]','','g'))>4 THEN
   RAISE EXCEPTION 'Store only the last four digits of an account reference'; END IF;$new$
  );
  IF v_def = v_original OR position($marker$item.key LIKE 'account%'$marker$ IN v_def) = 0 THEN
    RAISE EXCEPTION 'Could not safely strengthen the customer account-reference restriction';
  END IF;
  EXECUTE v_def;

  v_oid := to_regprocedure('public.charis_import_consented_batch(uuid,uuid,jsonb,jsonb,uuid)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Migration 041 is required before migration 096';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_original := v_def;
  v_def := replace(
    v_def,
    $old$OR jsonb_typeof(a.value)<>'string' OR length(a.value#>>'{}')>500) THEN v_reason:='invalid_attributes';$old$,
    $new$OR jsonb_typeof(a.value)<>'string' OR length(a.value#>>'{}')>500
    OR ((a.key LIKE 'account%' OR a.key LIKE 'acct%') AND a.key <> 'account_type')) THEN v_reason:='invalid_attributes';$new$
  );
  IF v_def = v_original OR position($marker$(a.key LIKE 'account%' OR a.key LIKE 'acct%')$marker$ IN v_def) = 0 THEN
    RAISE EXCEPTION 'Could not safely strengthen the customer import account-reference restriction';
  END IF;
  EXECUTE v_def;
END;
$migration$;

COMMIT;
