BEGIN;

-- Keep a permanent tombstone row so historical campaign, consent and delivery
-- records retain their original contact UUIDs. The personal contact profile is
-- redacted and removed from all active/archived directory views.
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMENT ON COLUMN public.contacts.deleted_at IS
  'Permanent profile-removal marker. Deleted profiles are redacted and never restorable; historical records retain the contact UUID.';

CREATE OR REPLACE FUNCTION public.charis_contact_delete(p_org uuid,p_contact uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE
  v_customer public.contacts;
BEGIN
  IF NOT public.can_manage_contacts(p_org) THEN
    RAISE EXCEPTION 'Not authorised to remove customers';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=p_org AND status='active') THEN
    RAISE EXCEPTION 'Charis workspace must be active';
  END IF;

  SELECT * INTO v_customer
  FROM public.contacts
  WHERE organization_id=p_org AND id=p_contact
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;
  IF v_customer.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Customer profile has already been permanently removed';
  END IF;

  -- Never redact a profile that is still required by a live or historical bank
  -- operation. Archive remains available for these records.
  IF EXISTS(SELECT 1 FROM public.charis_credit_auto_candidates_056 WHERE organization_id=p_org AND contact_id=p_contact)
     OR EXISTS(SELECT 1 FROM public.charis_credit_email_dispatches WHERE organization_id=p_org AND recipient_id=p_contact)
     OR EXISTS(SELECT 1 FROM public.charis_credit_followups WHERE organization_id=p_org AND contact_id=p_contact)
     OR EXISTS(SELECT 1 FROM public.charis_credit_reminder_items WHERE organization_id=p_org AND contact_id=p_contact)
     OR EXISTS(SELECT 1 FROM public.charis_loans WHERE organization_id=p_org AND contact_id=p_contact)
     OR EXISTS(SELECT 1 FROM public.charis_service_notices WHERE organization_id=p_org AND contact_id=p_contact) THEN
    RAISE EXCEPTION 'Customer is linked to bank operations and cannot be permanently removed. Archive the customer instead';
  END IF;

  -- Retain recipient snapshots, consent records, audit events and suppressions.
  -- Revoke outstanding preference links without deleting their audit trail.
  UPDATE public.charis_email_preference_tokens
  SET expires_at=least(expires_at,now())
  WHERE organization_id=p_org AND contact_id=p_contact;

  DELETE FROM public.contact_list_members
  WHERE organization_id=p_org AND contact_id=p_contact;
  DELETE FROM public.charis_zoho_contact_memberships
  WHERE organization_id=p_org AND contact_id=p_contact;
  DELETE FROM public.charis_customer_locations
  WHERE organization_id=p_org AND contact_id=p_contact;

  UPDATE public.contacts
  SET deleted_at=now(),
      archived_at=coalesce(archived_at,now()),
      archived_by=auth.uid(),
      first_name='',
      last_name='',
      email=NULL,
      phone=NULL,
      attributes='{}'::jsonb,
      email_validation_status='not_checked',
      email_validation_reason=NULL,
      email_validated_at=NULL,
      updated_at=now()
  WHERE organization_id=p_org AND id=p_contact;

  INSERT INTO public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
  VALUES(
    p_org,auth.uid(),'contact.deleted','contact',p_contact::text,
    jsonb_build_object(
      'profile_removed',true,
      'campaign_delivery_history_retained',true,
      'consent_history_retained',true,
      'suppression_records_retained',true
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.charis_contact_delete(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_contact_delete(uuid,uuid) TO authenticated;

-- A deleted profile can never be restored or edited back into the directory.
CREATE OR REPLACE FUNCTION public.charis_guard_deleted_contact_profile_112()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=''
AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL AND (
    NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR
    NEW.archived_at IS DISTINCT FROM OLD.archived_at OR
    NEW.first_name IS DISTINCT FROM OLD.first_name OR
    NEW.last_name IS DISTINCT FROM OLD.last_name OR
    NEW.email IS DISTINCT FROM OLD.email OR
    NEW.phone IS DISTINCT FROM OLD.phone OR
    NEW.attributes IS DISTINCT FROM OLD.attributes
  ) THEN
    RAISE EXCEPTION 'Customer profile has been permanently removed and cannot be restored';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS charis_guard_deleted_contact_profile_112 ON public.contacts;
CREATE TRIGGER charis_guard_deleted_contact_profile_112
BEFORE UPDATE ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.charis_guard_deleted_contact_profile_112();

COMMIT;
NOTIFY pgrst,'reload schema';
