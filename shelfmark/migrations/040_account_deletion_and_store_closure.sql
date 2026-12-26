-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Self-serve login deletion removes the staff account, sessions, and unused links.
-- A sole owner must close the store before that login can be deleted.
-- Migration numbers 038 and 039 are already used, so this change is 040.

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.store_closure_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  requested_by text NOT NULL,
  status text NOT NULL CHECK (status IN ('REQUESTED', 'COMPLETED')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

ALTER TABLE public.store_closure_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_closure_requests FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_closure_requests_owner ON public.store_closure_requests;
CREATE POLICY store_closure_requests_owner ON public.store_closure_requests
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  )
  WITH CHECK (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  );

GRANT SELECT, INSERT, UPDATE ON public.store_closure_requests TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_closure_requests FROM anon;

CREATE OR REPLACE FUNCTION app_private.execute_account_deletion(p_user_sub text, p_store_id uuid)
RETURNS TABLE (
  status text,
  code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owned record;
  owner_count integer;
  store_closed timestamptz;
  account uuid;
BEGIN
  IF p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
    status := 'BLOCKED';
    code := 'UNAUTHENTICATED';
    RETURN NEXT;
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(872314, hashtext(p_user_sub));

  PERFORM 1
     FROM public.store_memberships m
    WHERE m.user_sub = p_user_sub
    FOR UPDATE;

  FOR owned IN
    SELECT m.store_id
      FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND m.role = 'OWNER'
     ORDER BY m.store_id
  LOOP
    PERFORM pg_advisory_xact_lock(872315, hashtext(owned.store_id::text));
    PERFORM 1
       FROM public.store_memberships locked
      WHERE locked.store_id = owned.store_id
        AND locked.role = 'OWNER'
      FOR UPDATE;

    SELECT count(*)::integer
      INTO owner_count
      FROM public.store_memberships remaining
     WHERE remaining.store_id = owned.store_id
       AND remaining.role = 'OWNER';

    SELECT s.closed_at
      INTO store_closed
      FROM public.stores s
     WHERE s.id = owned.store_id;

    IF owner_count <= 1 AND store_closed IS NULL THEN
      INSERT INTO public.account_deletion_requests (user_sub, store_id, status, note)
      VALUES (
        p_user_sub,
        coalesce(p_store_id, owned.store_id),
        'BLOCKED_SOLE_OWNER',
        'Assign another store owner or close the store before deleting your account.'
      );
      status := 'BLOCKED';
      code := 'SOLE_OWNER';
      RETURN NEXT;
      RETURN;
    END IF;
  END LOOP;

  SELECT a.id INTO account
    FROM public.staff_accounts a
   WHERE a.user_sub = p_user_sub;

  IF account IS NOT NULL THEN
    UPDATE public.staff_sessions
       SET revoked_at = coalesce(revoked_at, now())
     WHERE account_id = account
       AND revoked_at IS NULL;
    UPDATE public.staff_auth_tokens
       SET revoked_at = coalesce(revoked_at, now())
     WHERE account_id = account
       AND used_at IS NULL
       AND revoked_at IS NULL;
    UPDATE public.staff_accounts
       SET email = 'deleted+' || account::text || '@invalid.local',
           display_name = 'Deleted account',
           password_hash = NULL,
           password_set_at = NULL,
           status = 'DISABLED',
           updated_at = now()
     WHERE id = account;
  END IF;

  UPDATE public.store_memberships
     SET display_name = 'Deleted account',
         updated_at = now()
   WHERE user_sub = p_user_sub;
  DELETE FROM public.store_staff_pins WHERE user_sub = p_user_sub;
  DELETE FROM public.user_onboarding_state WHERE user_sub = p_user_sub;
  UPDATE public.auth_refresh_tokens
     SET revoked_at = coalesce(revoked_at, now()),
         revoke_reason = coalesce(revoke_reason, 'ADMIN')
   WHERE user_sub = p_user_sub
     AND revoked_at IS NULL;
  DELETE FROM public.store_memberships WHERE user_sub = p_user_sub;

  INSERT INTO public.account_deletion_requests (user_sub, store_id, status, note, completed_at)
  VALUES (
    p_user_sub,
    p_store_id,
    'COMPLETED',
    'Account deleted from CypressBound.',
    now()
  );

  status := 'COMPLETED';
  code := NULL;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION app_private.execute_account_deletion(text, uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cypressbound_app') THEN
    GRANT EXECUTE ON FUNCTION app_private.execute_account_deletion(text, uuid) TO cypressbound_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION app_private.execute_account_deletion(text, uuid) TO authenticated;
  END IF;
END $$;
