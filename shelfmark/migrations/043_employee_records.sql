-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Employee photos, titles, and permission-gated employee records.

ALTER TABLE public.store_memberships ADD COLUMN IF NOT EXISTS job_title text;
ALTER TABLE public.store_memberships ADD COLUMN IF NOT EXISTS photo_mime text;
ALTER TABLE public.store_memberships ADD COLUMN IF NOT EXISTS photo_data bytea;

ALTER TABLE public.store_memberships DROP CONSTRAINT IF EXISTS store_memberships_photo_mime_check;
ALTER TABLE public.store_memberships
  ADD CONSTRAINT store_memberships_photo_mime_check
  CHECK (photo_mime IS NULL OR photo_mime IN ('image/png', 'image/jpeg', 'image/webp'));

CREATE TABLE IF NOT EXISTS public.employee_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES public.store_memberships(id) ON DELETE CASCADE,
  record_type text NOT NULL CHECK (record_type IN ('onboarding', 'hr_document', 'note', 'certification', 'emergency_contact', 'review')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  notes text,
  document_name text,
  document_mime_type text,
  document_data bytea,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_records_document_mime_check CHECK (
    document_mime_type IS NULL OR document_mime_type IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain')
  )
);

CREATE INDEX IF NOT EXISTS idx_employee_records_store_member
  ON public.employee_records (store_id, membership_id, created_at DESC);

ALTER TABLE public.employee_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_records FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_records_manager ON public.employee_records;
CREATE POLICY employee_records_manager ON public.employee_records
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_records TO cypressbound_app, authenticated;
REVOKE ALL ON public.employee_records FROM anon;
