-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Lock every membership insert on the staff email, keep the single-store pilot
-- check on the gated insert, and limit Square quarantine functions to the app role.

CREATE OR REPLACE FUNCTION app_private.staff_membership_lock_key(p_user_sub text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT coalesce(
    (SELECT a.email FROM public.staff_accounts a WHERE a.user_sub = p_user_sub),
    p_user_sub
  );
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_store_links_on_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  account uuid;
BEGIN
  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(NEW.user_sub));
  SELECT a.id INTO account
    FROM public.staff_accounts a
   WHERE a.user_sub = NEW.user_sub;
  IF account IS NOT NULL THEN
    PERFORM app_private.staff_revoke_account_tokens(account);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_insert_store_membership(
  p_user_sub text,
  p_store_id uuid,
  p_role text,
  p_display_name text,
  p_access_status text,
  p_pilot_on boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_user_sub IS NULL OR btrim(p_user_sub) = '' OR p_store_id IS NULL THEN
    RETURN 'invalid';
  END IF;
  IF p_role NOT IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK') THEN
    RETURN 'bad_role';
  END IF;
  IF coalesce(p_access_status, 'ACTIVE') NOT IN ('ACTIVE', 'PENDING', 'DISABLED') THEN
    RETURN 'bad_status';
  END IF;

  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(p_user_sub));

  IF coalesce(p_pilot_on, true) AND EXISTS (
    SELECT 1
      FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND m.store_id <> p_store_id
  ) THEN
    RETURN 'pilot_blocked';
  END IF;

  BEGIN
    INSERT INTO public.store_memberships (user_sub, store_id, role, display_name, access_status)
    VALUES (
      p_user_sub,
      p_store_id,
      p_role,
      nullif(btrim(coalesce(p_display_name, '')), ''),
      coalesce(p_access_status, 'ACTIVE')
    );
  EXCEPTION WHEN unique_violation THEN
    RETURN 'exists';
  END;
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.claim_flagship_store(p_user_sub text, p_display_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  flagship_id uuid;
  members bigint;
  inserted text;
BEGIN
  PERFORM pg_advisory_xact_lock(805847716);

  IF p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
    RETURN 'not_configured';
  END IF;

  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(p_user_sub));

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

  inserted := app_private.staff_insert_store_membership(
    p_user_sub,
    flagship_id,
    'OWNER',
    p_display_name,
    'ACTIVE',
    false
  );
  IF inserted = 'exists' THEN
    RETURN 'already_member';
  END IF;
  IF inserted <> 'ok' THEN
    RETURN 'not_configured';
  END IF;
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_upsert_pending_invite(
  p_store_id uuid,
  p_user_sub text,
  p_role text,
  p_display_name text,
  p_caller_role text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_role text;
  member_status text;
  inserted text;
BEGIN
  IF p_role NOT IN ('CO_OWNER_MANAGER', 'CLERK') THEN
    RETURN 'bad_role';
  END IF;
  IF p_caller_role NOT IN ('OWNER', 'CO_OWNER_MANAGER') THEN
    RETURN 'forbidden_role';
  END IF;
  IF p_role = 'CO_OWNER_MANAGER' AND p_caller_role <> 'OWNER' THEN
    RETURN 'forbidden_role';
  END IF;

  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(p_user_sub));

  SELECT m.role, coalesce(m.access_status, 'ACTIVE')
    INTO member_role, member_status
    FROM public.store_memberships m
   WHERE m.store_id = p_store_id
     AND m.user_sub = p_user_sub
   FOR UPDATE;

  IF member_role = 'OWNER' THEN
    RETURN 'owner';
  END IF;
  IF member_role IS NULL THEN
    inserted := app_private.staff_insert_store_membership(
      p_user_sub,
      p_store_id,
      p_role,
      p_display_name,
      'PENDING',
      false
    );
    IF inserted = 'ok' THEN
      RETURN 'pending';
    END IF;
    IF inserted = 'exists' THEN
      SELECT m.role, coalesce(m.access_status, 'ACTIVE')
        INTO member_role, member_status
        FROM public.store_memberships m
       WHERE m.store_id = p_store_id
         AND m.user_sub = p_user_sub;
    ELSE
      RETURN 'bad_role';
    END IF;
  END IF;
  IF member_role = 'OWNER' THEN
    RETURN 'owner';
  END IF;
  IF member_status = 'ACTIVE' THEN
    RETURN 'already_active';
  END IF;
  IF member_status = 'DISABLED' THEN
    RETURN 'disabled';
  END IF;
  IF member_role = 'CO_OWNER_MANAGER' AND p_caller_role <> 'OWNER' THEN
    RETURN 'forbidden_role';
  END IF;
  IF p_role IS DISTINCT FROM member_role THEN
    IF p_caller_role <> 'OWNER' THEN
      RETURN 'forbidden_role';
    END IF;
    UPDATE public.store_memberships
       SET role = p_role,
           display_name = coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), display_name),
           access_status = 'PENDING',
           updated_at = now()
     WHERE store_id = p_store_id
       AND user_sub = p_user_sub
       AND role <> 'OWNER'
       AND coalesce(access_status, 'ACTIVE') = 'PENDING';
    RETURN 'pending';
  END IF;
  UPDATE public.store_memberships
     SET display_name = coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), display_name),
         access_status = 'PENDING',
         updated_at = now()
   WHERE store_id = p_store_id
     AND user_sub = p_user_sub
     AND role <> 'OWNER'
     AND coalesce(access_status, 'ACTIVE') = 'PENDING';
  RETURN 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.pilot_diagnostics()
RETURNS TABLE (
  active_store_count bigint,
  multi_store_pending_token_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    (SELECT count(*)::bigint FROM public.stores) AS active_store_count,
    (
      SELECT count(*)::bigint
        FROM public.staff_auth_tokens t
        JOIN public.staff_accounts a ON a.id = t.account_id
       WHERE t.used_at IS NULL
         AND t.revoked_at IS NULL
         AND t.expires_at > now()
         AND (
           SELECT count(DISTINCT m.store_id)
             FROM public.store_memberships m
            WHERE m.user_sub = a.user_sub
         ) > 1
    ) AS multi_store_pending_token_count;
$$;

REVOKE ALL ON FUNCTION app_private.staff_membership_lock_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_insert_store_membership(text, uuid, text, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.pilot_diagnostics() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.claim_flagship_store(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.staff_membership_lock_key(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_insert_store_membership(text, uuid, text, text, text, boolean) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.pilot_diagnostics() TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.claim_flagship_store(text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text, text) TO cypressbound_app;

REVOKE ALL ON FUNCTION app_private.quarantine_square_webhook(text, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.quarantine_square_webhook(text, text, text, text, jsonb) FROM authenticated;
REVOKE ALL ON FUNCTION app_private.square_webhook_quarantined(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.square_webhook_quarantined(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION app_private.quarantine_square_webhook(text, text, text, text, jsonb) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.square_webhook_quarantined(text) TO cypressbound_app;
