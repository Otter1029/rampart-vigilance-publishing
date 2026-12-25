-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Handoff and invite guards, hash isolation, PIN counter isolation, and refresh-token context.
-- Rerunnable: drop every overload, then recreate.

DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app_private'
       AND p.proname IN (
         'staff_account_by_email',
         'staff_account_by_sub',
         'staff_read_session',
         'staff_upsert_pending_invite',
         'staff_rehash_password'
       )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn.sig);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION app_private.staff_account_by_email(p_email text)
RETURNS TABLE (
  id uuid,
  email text,
  user_sub text,
  display_name text,
  password_set boolean,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, (a.password_hash IS NOT NULL), a.status
    FROM public.staff_accounts a
   WHERE a.email = lower(btrim(coalesce(p_email, '')))
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_account_by_sub(p_user_sub text)
RETURNS TABLE (
  id uuid,
  email text,
  user_sub text,
  display_name text,
  password_set boolean,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, (a.password_hash IS NOT NULL), a.status
    FROM public.staff_accounts a
   WHERE a.user_sub = p_user_sub
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_read_session(p_token_hash text)
RETURNS TABLE (
  id uuid,
  email text,
  user_sub text,
  display_name text,
  password_set boolean,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, (a.password_hash IS NOT NULL), a.status
    FROM public.staff_sessions s
    JOIN public.staff_accounts a ON a.id = s.account_id
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_password_hash_for_verify(p_account_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.password_hash
    FROM public.staff_accounts a
   WHERE a.id = p_account_id
     AND a.status = 'ACTIVE'
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_rehash_password(
  p_account_id uuid,
  p_password_hash text,
  p_old_hash text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  updated integer;
BEGIN
  UPDATE public.staff_accounts
     SET password_hash = p_password_hash,
         password_set_at = coalesce(password_set_at, now()),
         updated_at = now()
   WHERE id = p_account_id
     AND status = 'ACTIVE'
     AND password_hash IS NOT NULL
     AND password_hash = p_old_hash;
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated = 1;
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
  IF member_role = 'CO_OWNER_MANAGER' AND p_caller_role <> 'OWNER' THEN
    RETURN 'forbidden_role';
  END IF;
  IF p_role IS DISTINCT FROM member_role THEN
    IF p_caller_role <> 'OWNER' THEN
      RETURN 'forbidden_role';
    END IF;
  END IF;
  UPDATE public.store_memberships
     SET role = CASE WHEN p_caller_role = 'OWNER' THEN p_role ELSE member_role END,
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

CREATE OR REPLACE FUNCTION app_private.staff_record_invite(
  p_store_id uuid,
  p_account_id uuid,
  p_email text,
  p_role text,
  p_invited_by text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  INSERT INTO public.staff_invites (store_id, account_id, email, role, invited_by)
  VALUES (p_store_id, p_account_id, p_email, p_role, p_invited_by)
  ON CONFLICT (store_id, account_id) DO UPDATE
    SET email = excluded.email;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_has_pending_membership(p_user_sub text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND m.access_status = 'PENDING'
  );
$$;

CREATE OR REPLACE FUNCTION app_private.staff_list_pending_invites(p_user_sub text)
RETURNS TABLE (
  store_id uuid,
  slug text,
  display_name text,
  role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.slug, s.display_name, m.role
    FROM public.store_memberships m
    JOIN public.stores s ON s.id = m.store_id
   WHERE m.user_sub = p_user_sub
     AND m.access_status = 'PENDING'
   ORDER BY s.display_name;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_accept_pending_invite(p_user_sub text, p_store_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_status text;
  has_password boolean;
BEGIN
  SELECT coalesce(m.access_status, 'ACTIVE')
    INTO member_status
    FROM public.store_memberships m
   WHERE m.store_id = p_store_id
     AND m.user_sub = p_user_sub;
  IF member_status IS NULL THEN
    RETURN 'missing';
  END IF;
  IF member_status <> 'PENDING' THEN
    RETURN 'not_pending';
  END IF;
  SELECT a.password_hash IS NOT NULL
    INTO has_password
    FROM public.staff_accounts a
   WHERE a.user_sub = p_user_sub
     AND a.status = 'ACTIVE';
  IF NOT coalesce(has_password, false) THEN
    RETURN 'password_required';
  END IF;
  UPDATE public.store_memberships
     SET access_status = 'ACTIVE',
         updated_at = now()
   WHERE store_id = p_store_id
     AND user_sub = p_user_sub
     AND access_status = 'PENDING'
     AND role <> 'OWNER';
  RETURN 'ok';
END;
$$;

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
     WHERE id = pin_row.id
       AND store_id = store
       AND user_sub = p_user_sub;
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
     AND store_id = store
     AND user_sub = p_user_sub
   RETURNING public.store_staff_pins.locked_until
        INTO pin_row.locked_until;

  locked := (locked_until IS NOT NULL AND locked_until > now())
    OR (pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now());
  display_name := pin_row.display_name;
  role := pin_row.role;
  RETURN NEXT;
END;
$$;

REVOKE SELECT ON public.staff_accounts FROM PUBLIC, authenticated, anon, cypressbound_app;
GRANT SELECT (id, email, user_sub, display_name, status, password_set_at, created_at, updated_at)
  ON public.staff_accounts TO cypressbound_app;

DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app_private'
       AND (
         p.proname LIKE 'staff_%'
         OR p.proname IN (
           'ensure_flagship_owner_staff',
           'record_staff_pin_attempt',
           'clear_staff_pin_lockout',
           'sync_staff_pin_membership',
           'rotate_refresh_token'
         )
       )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', fn.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO cypressbound_app', fn.sig);
  END LOOP;
END $$;

ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
