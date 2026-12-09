-- Charis migration 105: attach existing active contacts to the selected list on re-import.
-- Duplicate contact rows remain duplicates; this only restores their list membership.
-- Suppressed and archived contacts are never reactivated or attached.
BEGIN;

DO $migration$
DECLARE
  v_oid regprocedure := to_regprocedure('public.charis_import_consented_batch(uuid,uuid,jsonb,jsonb,uuid)');
  v_def text;
  v_anchor integer;
  v_pos integer;
  v_marker text := 'IF v_reason IS NOT NULL THEN';
  v_patch text := $patch$
   -- Existing active, non-suppressed contacts must be linked to the selected
   -- group during re-import; duplicate handling must not silently omit them.
   -- Archived contacts and suppressed addresses remain excluded.
   IF v_reason='existing_email' AND p_list IS NOT NULL THEN
    SELECT c.id INTO v_contact
    FROM public.contacts c
    WHERE c.organization_id=p_org
      AND lower(c.email)=v_email
      AND c.archived_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.email_suppressions s
        WHERE s.organization_id=p_org AND s.email=v_email
      )
    LIMIT 1;
    IF v_contact IS NOT NULL THEN
     INSERT INTO public.contact_list_members(organization_id,list_id,contact_id)
     VALUES(p_org,p_list,v_contact)
     ON CONFLICT(list_id,contact_id) DO NOTHING;
    END IF;
   END IF;
$patch$;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'Required contact import function is missing';
  END IF;

  v_def := pg_get_functiondef(v_oid);
  v_anchor := strpos(v_def, 'v_reason:=''existing_email'';');
  IF v_anchor=0 THEN
    RAISE EXCEPTION 'Could not locate existing-email detection; migration stopped safely';
  END IF;

  v_pos := v_anchor - 1 + strpos(substr(v_def,v_anchor), v_marker);
  IF v_pos < v_anchor THEN
    RAISE EXCEPTION 'Could not locate duplicate-handling block; migration stopped safely';
  END IF;

  v_pos := v_pos + length(v_marker);
  v_def := substr(v_def,1,v_pos) || chr(10) || v_patch || substr(v_def,v_pos+1);
  EXECUTE v_def;
END;
$migration$;

COMMIT;
