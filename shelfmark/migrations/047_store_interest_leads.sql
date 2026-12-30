-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Interested bookstore sign-ups stay private. The app role inserts and updates
-- them only through SECURITY DEFINER helpers, and cannot read the table directly.

CREATE TABLE IF NOT EXISTS public.store_interest_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_id text NOT NULL UNIQUE,
  store_name text NOT NULL,
  owner_contact_name text NOT NULL,
  email text NOT NULL,
  phone text,
  city_state text,
  website_socials text,
  current_pos_inventory text,
  approx_title_count text,
  plan_interest text NOT NULL,
  notes text,
  source text NOT NULL,
  source_page text NOT NULL,
  sheet_sync_status text NOT NULL DEFAULT 'pending',
  sheet_ref_id text,
  sheet_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_interest_leads_plan_check CHECK (plan_interest IN ('$49/mo', '$499/yr')),
  CONSTRAINT store_interest_leads_sync_check CHECK (sheet_sync_status IN ('pending', 'synced', 'failed'))
);

ALTER TABLE public.store_interest_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_interest_leads FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_interest_leads FROM PUBLIC;
REVOKE ALL ON TABLE public.store_interest_leads FROM cypressbound_app;

CREATE OR REPLACE FUNCTION app_private.submit_store_interest_lead(
  p_store_name text,
  p_owner_contact_name text,
  p_email text,
  p_phone text,
  p_city_state text,
  p_website_socials text,
  p_current_pos_inventory text,
  p_approx_title_count text,
  p_plan_interest text,
  p_notes text,
  p_source text,
  p_source_page text
)
RETURNS TABLE (id uuid, ref_id text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  new_id uuid;
  new_ref text;
BEGIN
  new_ref := 'CB-SIGNUP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  INSERT INTO public.store_interest_leads (
    ref_id, store_name, owner_contact_name, email, phone, city_state, website_socials,
    current_pos_inventory, approx_title_count, plan_interest, notes, source, source_page
  ) VALUES (
    new_ref,
    btrim(p_store_name),
    btrim(p_owner_contact_name),
    lower(btrim(p_email)),
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_city_state, '')), ''),
    nullif(btrim(coalesce(p_website_socials, '')), ''),
    nullif(btrim(coalesce(p_current_pos_inventory, '')), ''),
    nullif(btrim(coalesce(p_approx_title_count, '')), ''),
    p_plan_interest,
    nullif(btrim(coalesce(p_notes, '')), ''),
    btrim(p_source),
    btrim(p_source_page)
  )
  RETURNING store_interest_leads.id, store_interest_leads.ref_id INTO new_id, new_ref;
  id := new_id;
  ref_id := new_ref;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.update_store_interest_lead_sync(
  p_id uuid,
  p_status text,
  p_sheet_ref_id text,
  p_sheet_error text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_status NOT IN ('pending', 'synced', 'failed') THEN
    RAISE EXCEPTION 'Unknown sheet sync status';
  END IF;
  UPDATE public.store_interest_leads
     SET sheet_sync_status = p_status,
         sheet_ref_id = nullif(btrim(coalesce(p_sheet_ref_id, '')), ''),
         sheet_error = nullif(btrim(coalesce(p_sheet_error, '')), '')
   WHERE store_interest_leads.id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.list_store_interest_leads()
RETURNS TABLE (
  id uuid,
  ref_id text,
  store_name text,
  owner_contact_name text,
  email text,
  phone text,
  city_state text,
  website_socials text,
  current_pos_inventory text,
  approx_title_count text,
  plan_interest text,
  notes text,
  source text,
  source_page text,
  sheet_sync_status text,
  sheet_ref_id text,
  sheet_error text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    l.id, l.ref_id, l.store_name, l.owner_contact_name, l.email, l.phone, l.city_state,
    l.website_socials, l.current_pos_inventory, l.approx_title_count, l.plan_interest, l.notes,
    l.source, l.source_page, l.sheet_sync_status, l.sheet_ref_id, l.sheet_error, l.created_at
  FROM public.store_interest_leads l
  WHERE current_setting('app.current_role', true) = 'OWNER'
  ORDER BY l.created_at DESC;
$$;

REVOKE ALL ON FUNCTION app_private.submit_store_interest_lead(text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.update_store_interest_lead_sync(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.list_store_interest_leads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.submit_store_interest_lead(text, text, text, text, text, text, text, text, text, text, text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.update_store_interest_lead_sync(uuid, text, text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.list_store_interest_leads() TO cypressbound_app;
