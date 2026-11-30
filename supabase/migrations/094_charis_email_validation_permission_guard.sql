-- 094: Restrict email-validation metadata updates to staff with contact-management permission.
CREATE OR REPLACE FUNCTION public.charis_contact_email_validation_batch_093(
  p_org uuid,
  p_items jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL OR NOT public.can_manage_contacts(p_org) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>500 THEN
    RAISE EXCEPTION 'Invalid email validation batch';
  END IF;
  WITH items AS (
    SELECT lower(btrim(x.email)) email,x.status,x.reason,x.validated_at
    FROM jsonb_to_recordset(p_items) AS x(email text,status text,reason text,validated_at timestamptz)
    WHERE x.email IS NOT NULL AND length(x.email)<=254
      AND x.status IN ('valid','invalid','unknown')
  ), updated AS (
    UPDATE public.contacts c
    SET email_validation_status=i.status,
        email_validation_reason=left(i.reason,120),
        email_validated_at=i.validated_at,
        updated_at=now()
    FROM items i
    WHERE c.organization_id=p_org AND lower(c.email)=i.email
    RETURNING c.id
  )
  SELECT count(*)::integer INTO v_count FROM updated;
  RETURN v_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.charis_contact_email_validation_batch_093(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.charis_contact_email_validation_batch_093(uuid,jsonb) TO authenticated,service_role;
NOTIFY pgrst,'reload schema';
