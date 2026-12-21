-- Store private campaign files separately from public inline images.
BEGIN;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES(
  'charis-email-attachments',
  'charis-email-attachments',
  false,
  2097152,
  ARRAY[
    'application/pdf',
    'text/plain',
    'text/csv',
    'image/jpeg',
    'image/png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT(id) DO UPDATE SET
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.charis_campaign_attachments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  object_path text NOT NULL UNIQUE,
  file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 160),
  mime_type text NOT NULL CHECK(mime_type IN (
    'application/pdf','text/plain','text/csv','image/jpeg','image/png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )),
  byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 2097152),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS charis_campaign_attachments_org_created
  ON public.charis_campaign_attachments(organization_id,created_at DESC);
CREATE INDEX IF NOT EXISTS charis_campaign_attachments_created_by_idx ON public.charis_campaign_attachments(created_by);

ALTER TABLE public.charis_campaign_attachments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.charis_campaign_attachments FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.charis_campaign_attachments TO service_role;

COMMIT;
