-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Review hardening: token invalidation, disabled re-invite, atomic refresh, PIN device locks.

CREATE OR REPLACE FUNCTION app_private.staff_issue_token(
  p_account_id uuid,
  p_purpose text,
  p_token_hash text,
  p_hours integer,
  p_store_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_purpose NOT IN ('RESET', 'INVITE') THEN
    RAISE EXCEPTION 'invalid token purpose';
  END IF;
  UPDATE public.staff_auth_tokens
     SET used_at = now()
   WHERE account_id = p_account_id
     AND used_at IS NULL;
  INSERT INTO public.staff_auth_tokens (account_id, purpose, token_hash, expires_at, store_id)
  VALUES (p_account_id, p_purpose, p_token_hash, now() + make_interval(hours => greatest(p_hours, 1)), p_store_id);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_consume_password_token(p_token_hash text, p_password_hash text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  token_row public.staff_auth_tokens%ROWTYPE;
  account_status text;
  member_sub text;
BEGIN
  UPDATE public.staff_auth_tokens
     SET used_at = now()
   WHERE token_hash = p_token_hash
     AND used_at IS NULL
     AND expires_at > now()
  RETURNING * INTO token_row;
  IF token_row.id IS NULL THEN
    RETURN 'invalid';
  END IF;

  UPDATE public.staff_auth_tokens
     SET used_at = now()
   WHERE account_id = token_row.account_id
     AND used_at IS NULL;

  SELECT a.status, a.user_sub
    INTO account_status, member_sub
    FROM public.staff_accounts a
   WHERE a.id = token_row.account_id;
  IF account_status IS DISTINCT FROM 'ACTIVE' THEN
    RETURN 'invalid';
  END IF;

  UPDATE public.staff_accounts
     SET password_hash = p_password_hash,
         password_set_at = now(),
         updated_at = now()
   WHERE id = token_row.account_id;

  IF token_row.store_id IS NOT NULL THEN
    UPDATE public.store_memberships
       SET access_status = 'ACTIVE',
           updated_at = now()
     WHERE store_id = token_row.store_id
       AND user_sub = member_sub
       AND access_status = 'PENDING';
  END IF;

  PERFORM app_private.staff_revoke_account_access(token_row.account_id);
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_upsert_pending_invite(
  p_store_id uuid,
  p_user_sub text,
  p_role text,
  p_display_name text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_role text;
  member_status text;
BEGIN
  IF p_role NOT IN ('CO_OWNER_MANAGER', 'CLERK') THEN
    RETURN 'bad_role';
  END IF;
  SELECT m.role, coalesce(m.access_status, 'ACTIVE')
    INTO member_role, member_status
    FROM public.store_memberships m
   WHERE m.store_id = p_store_id
     AND m.user_sub = p_user_sub;
  IF member_role = 'OWNER' THEN
    RETURN 'owner';
  END IF;
  IF member_role IS NULL THEN
    INSERT INTO public.store_memberships (user_sub, store_id, role, display_name, access_status)
    VALUES (p_user_sub, p_store_id, p_role, nullif(btrim(coalesce(p_display_name, '')), ''), 'PENDING');
    RETURN 'pending';
  END IF;
  IF member_status = 'ACTIVE' THEN
    RETURN 'already_active';
  END IF;
  IF member_status = 'DISABLED' THEN
    RETURN 'disabled';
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
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_restore_store_access(p_user_sub text, p_store_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_role text;
  member_status text;
  has_password boolean;
BEGIN
  SELECT m.role, coalesce(m.access_status, 'ACTIVE')
    INTO member_role, member_status
    FROM public.store_memberships m
   WHERE m.store_id = p_store_id
     AND m.user_sub = p_user_sub;
  IF member_role IS NULL THEN
    RETURN 'missing';
  END IF;
  IF member_role = 'OWNER' THEN
    RETURN 'owner';
  END IF;
  IF member_status <> 'DISABLED' THEN
    RETURN 'not_disabled';
  END IF;
  SELECT a.password_hash IS NOT NULL
    INTO has_password
    FROM public.staff_accounts a
   WHERE a.user_sub = p_user_sub;
  UPDATE public.store_memberships
     SET access_status = CASE WHEN coalesce(has_password, false) THEN 'ACTIVE' ELSE 'PENDING' END,
         updated_at = now()
   WHERE store_id = p_store_id
     AND user_sub = p_user_sub
     AND role <> 'OWNER';
  UPDATE public.staff_accounts
     SET status = 'ACTIVE',
         updated_at = now()
   WHERE user_sub = p_user_sub
     AND status = 'DISABLED';
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.rotate_refresh_token(
  p_token_hash text,
  p_next_hash text,
  p_ttl_seconds integer
)
RETURNS TABLE (
  result text,
  user_sub text,
  family_id uuid,
  device_id text,
  platform text,
  app_version text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  token_row public.auth_refresh_tokens%ROWTYPE;
BEGIN
  SELECT *
    INTO token_row
    FROM public.auth_refresh_tokens t
   WHERE t.token_hash = p_token_hash
   FOR UPDATE;
  IF token_row.id IS NULL THEN
    result := 'invalid';
    RETURN NEXT;
    RETURN;
  END IF;
  IF token_row.revoked_at IS NOT NULL OR token_row.expires_at <= now() THEN
    result := 'invalid';
    user_sub := token_row.user_sub;
    family_id := token_row.family_id;
    RETURN NEXT;
    RETURN;
  END IF;
  IF token_row.used_at IS NOT NULL THEN
    UPDATE public.auth_refresh_tokens
       SET revoked_at = now(),
           revoke_reason = 'REUSE_DETECTED'
     WHERE public.auth_refresh_tokens.family_id = token_row.family_id
       AND revoked_at IS NULL;
    result := 'reuse';
    user_sub := token_row.user_sub;
    family_id := token_row.family_id;
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.auth_refresh_tokens
     SET used_at = now(),
         revoke_reason = 'ROTATED'
   WHERE id = token_row.id
     AND used_at IS NULL
     AND revoked_at IS NULL;
  IF NOT FOUND THEN
    UPDATE public.auth_refresh_tokens
       SET revoked_at = now(),
           revoke_reason = 'REUSE_DETECTED'
     WHERE public.auth_refresh_tokens.family_id = token_row.family_id
       AND revoked_at IS NULL;
    result := 'reuse';
    user_sub := token_row.user_sub;
    family_id := token_row.family_id;
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO public.auth_refresh_tokens (
    user_sub, family_id, token_hash, parent_id, device_id, platform, app_version, expires_at, store_id
  ) VALUES (
    token_row.user_sub,
    token_row.family_id,
    p_next_hash,
    token_row.id,
    token_row.device_id,
    token_row.platform,
    token_row.app_version,
    now() + make_interval(secs => greatest(p_ttl_seconds, 1)),
    token_row.store_id
  );

  result := 'ok';
  user_sub := token_row.user_sub;
  family_id := token_row.family_id;
  device_id := token_row.device_id;
  platform := token_row.platform;
  app_version := token_row.app_version;
  RETURN NEXT;
END;
$$;

CREATE TABLE IF NOT EXISTS public.staff_pin_device_locks (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_sub text NOT NULL,
  device_key text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, user_sub, device_key)
);

ALTER TABLE public.staff_pin_device_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pin_device_locks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_pin_device_locks_tenant ON public.staff_pin_device_locks;
CREATE POLICY staff_pin_device_locks_tenant ON public.staff_pin_device_locks
  FOR ALL TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id())
  WITH CHECK (store_id = app_private.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_pin_device_locks TO cypressbound_app, authenticated;
REVOKE ALL ON public.staff_pin_device_locks FROM PUBLIC;

DROP FUNCTION IF EXISTS app_private.record_staff_pin_attempt(text, boolean);

CREATE OR REPLACE FUNCTION app_private.record_staff_pin_attempt(
  p_user_sub text,
  p_success boolean,
  p_device_key text
)
RETURNS TABLE (
  locked boolean,
  failed_attempts integer,
  locked_until timestamptz,
  display_name text,
  role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  pin_row public.store_staff_pins%ROWTYPE;
  device_row public.staff_pin_device_locks%ROWTYPE;
  store uuid;
  device text;
BEGIN
  store := app_private.current_store_id();
  device := nullif(btrim(coalesce(p_device_key, '')), '');
  IF store IS NULL OR p_user_sub IS NULL OR btrim(p_user_sub) = '' OR device IS NULL THEN
    RETURN;
  END IF;

  SELECT *
    INTO pin_row
    FROM public.store_staff_pins p
   WHERE p.store_id = store
     AND p.user_sub = p_user_sub
     AND p.active = true
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO public.staff_pin_device_locks (store_id, user_sub, device_key, failed_attempts, locked_until)
  VALUES (store, p_user_sub, device, 0, NULL)
  ON CONFLICT (store_id, user_sub, device_key) DO NOTHING;

  SELECT *
    INTO device_row
    FROM public.staff_pin_device_locks d
   WHERE d.store_id = store
     AND d.user_sub = p_user_sub
     AND d.device_key = device
   FOR UPDATE;

  IF (pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now())
     OR (device_row.locked_until IS NOT NULL AND device_row.locked_until > now()) THEN
    locked := true;
    failed_attempts := greatest(pin_row.failed_attempts, device_row.failed_attempts);
    locked_until := coalesce(pin_row.locked_until, device_row.locked_until);
    display_name := pin_row.display_name;
    role := pin_row.role;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_success THEN
    UPDATE public.store_staff_pins
       SET failed_attempts = 0,
           locked_until = NULL,
           updated_at = now()
     WHERE id = pin_row.id;
    UPDATE public.staff_pin_device_locks
       SET failed_attempts = 0,
           locked_until = NULL,
           updated_at = now()
     WHERE store_id = store
       AND user_sub = p_user_sub
       AND device_key = device;
    locked := false;
    failed_attempts := 0;
    locked_until := NULL;
    display_name := pin_row.display_name;
    role := pin_row.role;
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.staff_pin_device_locks
     SET failed_attempts = device_row.failed_attempts + 1,
         locked_until = CASE
           WHEN device_row.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
           ELSE device_row.locked_until
         END,
         updated_at = now()
   WHERE store_id = store
     AND user_sub = p_user_sub
     AND device_key = device
   RETURNING public.staff_pin_device_locks.failed_attempts, public.staff_pin_device_locks.locked_until
        INTO failed_attempts, locked_until;

  UPDATE public.store_staff_pins
     SET failed_attempts = pin_row.failed_attempts + 1,
         locked_until = CASE
           WHEN pin_row.failed_attempts + 1 >= 20 THEN now() + interval '15 minutes'
           ELSE pin_row.locked_until
         END,
         updated_at = now()
   WHERE id = pin_row.id
   RETURNING public.store_staff_pins.locked_until
        INTO pin_row.locked_until;

  locked := (locked_until IS NOT NULL AND locked_until > now())
    OR (pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now());
  display_name := pin_row.display_name;
  role := pin_row.role;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.clear_staff_pin_lockout(p_user_sub text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  store uuid;
BEGIN
  store := app_private.current_store_id();
  IF store IS NULL OR p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
    RETURN;
  END IF;
  IF NOT app_private.has_store_role(store, ARRAY['OWNER', 'CO_OWNER_MANAGER']) THEN
    RAISE EXCEPTION 'owner or manager required';
  END IF;
  UPDATE public.store_staff_pins
     SET failed_attempts = 0,
         locked_until = NULL,
         updated_at = now()
   WHERE store_id = store
     AND user_sub = p_user_sub;
  UPDATE public.staff_pin_device_locks
     SET failed_attempts = 0,
         locked_until = NULL,
         updated_at = now()
   WHERE store_id = store
     AND user_sub = p_user_sub;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.sync_staff_pin_membership(p_user_sub text, p_role text, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  store uuid;
BEGIN
  store := app_private.current_store_id();
  IF store IS NULL OR p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
    RETURN;
  END IF;
  UPDATE public.store_staff_pins
     SET role = coalesce(nullif(btrim(coalesce(p_role, '')), ''), role),
         active = coalesce(p_active, active),
         updated_at = now()
   WHERE store_id = store
     AND user_sub = p_user_sub;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_has_any_membership(p_user_sub text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
  );
$$;

REVOKE ALL ON FUNCTION app_private.staff_has_any_membership(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.staff_has_any_membership(text) TO cypressbound_app, authenticated;

REVOKE ALL ON FUNCTION app_private.staff_restore_store_access(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.rotate_refresh_token(text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.clear_staff_pin_lockout(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.sync_staff_pin_membership(text, text, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_private.staff_restore_store_access(text, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.rotate_refresh_token(text, text, integer) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.clear_staff_pin_lockout(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.sync_staff_pin_membership(text, text, boolean) TO cypressbound_app, authenticated;
