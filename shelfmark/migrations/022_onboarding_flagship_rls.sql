-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Onboarding flagship claim and store web-address checks under FORCE RLS.
-- Unclaimed flagship rows are hidden from cypressbound_app until a membership exists.

CREATE OR REPLACE FUNCTION app_private.flagship_store_status()
RETURNS TABLE (
  flagship_exists boolean,
  member_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1
        FROM public.stores s
       WHERE s.is_flagship = true
    ) AS flagship_exists,
    COALESCE((
      SELECT count(*)::bigint
        FROM public.store_memberships m
        JOIN public.stores s ON s.id = m.store_id
       WHERE s.is_flagship = true
    ), 0) AS member_count;
$$;

CREATE OR REPLACE FUNCTION app_private.claim_flagship_store(p_user_sub text, p_display_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  flagship_id uuid;
  members bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(805847716);

  IF p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
    RETURN 'not_configured';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
  ) THEN
    RETURN 'already_member';
  END IF;

  SELECT s.id
    INTO flagship_id
    FROM public.stores s
   WHERE s.is_flagship = true
   LIMIT 1
   FOR UPDATE;

  IF flagship_id IS NULL THEN
    RETURN 'not_configured';
  END IF;

  SELECT count(*)::bigint
    INTO members
    FROM public.store_memberships m
   WHERE m.store_id = flagship_id;

  IF members > 0 THEN
    RETURN 'already_claimed';
  END IF;

  INSERT INTO public.store_memberships (user_sub, store_id, role, display_name)
  VALUES (p_user_sub, flagship_id, 'OWNER', p_display_name);

  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.store_web_address_taken(p_slug text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.stores s
     WHERE s.slug = p_slug
  );
$$;

REVOKE ALL ON FUNCTION app_private.flagship_store_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.claim_flagship_store(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.store_web_address_taken(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cypressbound_app') THEN
    GRANT EXECUTE ON FUNCTION app_private.flagship_store_status() TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.claim_flagship_store(text, text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.store_web_address_taken(text) TO cypressbound_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION app_private.flagship_store_status() TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.claim_flagship_store(text, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.store_web_address_taken(text) TO authenticated;
  END IF;
END $$;
