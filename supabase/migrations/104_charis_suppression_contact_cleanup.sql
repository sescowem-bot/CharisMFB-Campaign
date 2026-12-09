-- 104: Keep suppressed addresses out of active contacts and saved groups.
-- Suppression records remain permanent and authoritative; contacts are archived, not erased.
BEGIN;
CREATE OR REPLACE FUNCTION public.charis_archive_suppressed_contact_104()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $$
BEGIN
  IF nullif(btrim(NEW.email),'') IS NULL THEN RETURN NEW; END IF;

  UPDATE public.contacts c
  SET archived_at=coalesce(c.archived_at,now()),updated_at=now()
  WHERE c.organization_id=NEW.organization_id
    AND lower(btrim(c.email))=lower(btrim(NEW.email))
    AND c.archived_at IS NULL;

  DELETE FROM public.contact_list_members lm
  USING public.contacts c
  WHERE lm.organization_id=NEW.organization_id
    AND lm.contact_id=c.id
    AND c.organization_id=NEW.organization_id
    AND lower(btrim(c.email))=lower(btrim(NEW.email));

  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS charis_archive_suppressed_contact_104 ON public.email_suppressions;
CREATE TRIGGER charis_archive_suppressed_contact_104
AFTER INSERT OR UPDATE OF email,reason ON public.email_suppressions
FOR EACH ROW EXECUTE FUNCTION public.charis_archive_suppressed_contact_104();

-- Apply the same cleanup to existing suppressions without deleting customer records.
DO $$
BEGIN
  UPDATE public.contacts c
  SET archived_at=coalesce(c.archived_at,now()),updated_at=now()
  WHERE c.archived_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.email_suppressions s
      WHERE s.organization_id=c.organization_id
        AND lower(btrim(s.email))=lower(btrim(c.email))
    );

  DELETE FROM public.contact_list_members lm
  USING public.contacts c
  WHERE lm.organization_id=c.organization_id
    AND lm.contact_id=c.id
    AND EXISTS (
      SELECT 1 FROM public.email_suppressions s
      WHERE s.organization_id=c.organization_id
        AND lower(btrim(s.email))=lower(btrim(c.email))
    );
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
