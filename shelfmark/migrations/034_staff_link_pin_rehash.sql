-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Cross-store link facts, PIN lock independent of device, and compare-and-swap rehash.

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
         'staff_rehash_password',
         'staff_account_link_facts',
         'staff_claim_invite_account',
         'record_staff_pin_attempt'
       )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn.sig);
  END LOOP;
END $$;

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

CREATE OR REPLACE FUNCTION app_private.staff_account_link_facts(p_user_sub text)
RETURNS TABLE (
  store_id uuid,
  role text,
  access_status text,
  password_set boolean,
  has_session boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT m.store_id,
         m.role,
         coalesce(m.access_status, 'ACTIVE'),
         (a.password_hash IS NOT NULL),
         EXISTS (
           SELECT 1 FROM public.staff_sessions s
            WHERE s.account_id = a.id
         )
    FROM public.staff_accounts a
    LEFT JOIN public.store_memberships m ON m.user_sub = a.user_sub
   WHERE a.user_sub = p_user_sub;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_claim_invite_account(
  p_email text,
  p_user_sub text,
  p_display_name text
)
RETURNS TABLE (
  id uuid,
  email text,
  user_sub text,
  display_name text,
  password_set boolean,
  status text,
  created boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  inserted public.staff_accounts%ROWTYPE;
BEGIN
  INSERT INTO public.staff_accounts (email, user_sub, display_name, status)
  VALUES (
    lower(btrim(coalesce(p_email, ''))),
    p_user_sub,
    nullif(btrim(coalesce(p_display_name, '')), ''),
    'ACTIVE'
  )
  ON CONFLICT ON CONSTRAINT staff_accounts_email_key DO NOTHING
  RETURNING * INTO inserted;

  IF inserted.id IS NOT NULL THEN
    id := inserted.id;
    email := inserted.email;
    user_sub := inserted.user_sub;
    display_name := inserted.display_name;
    password_set := inserted.password_hash IS NOT NULL;
    status := inserted.status;
    created := true;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT a.id, a.email, a.user_sub, a.display_name, (a.password_hash IS NOT NULL), a.status, false
    INTO id, email, user_sub, display_name, password_set, status, created
    FROM public.staff_accounts a
   WHERE a.email = lower(btrim(coalesce(p_email, '')))
   LIMIT 1;
  IF id IS NOT NULL THEN
    RETURN NEXT;
  END IF;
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
  IF store IS NULL OR p_user_sub IS NULL OR btrim(p_user_sub) = '' THEN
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

  IF device IS NOT NULL THEN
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
  END IF;

  IF (pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now())
     OR (device IS NOT NULL AND device_row.locked_until IS NOT NULL AND device_row.locked_until > now()) THEN
    locked := true;
    failed_attempts := greatest(pin_row.failed_attempts, coalesce(device_row.failed_attempts, 0));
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
    IF device IS NOT NULL THEN
      UPDATE public.staff_pin_device_locks
         SET failed_attempts = 0,
             locked_until = NULL,
             updated_at = now()
       WHERE store_id = store
         AND user_sub = p_user_sub
         AND device_key = device;
    END IF;
    locked := false;
    failed_attempts := 0;
    locked_until := NULL;
    display_name := pin_row.display_name;
    role := pin_row.role;
    RETURN NEXT;
    RETURN;
  END IF;

  IF device IS NOT NULL THEN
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
  END IF;

  UPDATE public.store_staff_pins
     SET failed_attempts = pin_row.failed_attempts + 1,
         locked_until = CASE
           WHEN pin_row.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
           ELSE pin_row.locked_until
         END,
         updated_at = now()
   WHERE id = pin_row.id
     AND store_id = store
     AND user_sub = p_user_sub
   RETURNING public.store_staff_pins.failed_attempts, public.store_staff_pins.locked_until
        INTO pin_row.failed_attempts, pin_row.locked_until;

  failed_attempts := pin_row.failed_attempts;
  locked := (pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now())
    OR (locked_until IS NOT NULL AND locked_until > now());
  locked_until := coalesce(pin_row.locked_until, locked_until);
  display_name := pin_row.display_name;
  role := pin_row.role;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION app_private.staff_rehash_password(uuid, text, text) FROM PUBLIC, authenticated, anon;
REVOKE ALL ON FUNCTION app_private.staff_account_link_facts(text) FROM PUBLIC, authenticated, anon;
REVOKE ALL ON FUNCTION app_private.staff_claim_invite_account(text, text, text) FROM PUBLIC, authenticated, anon;
REVOKE ALL ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) FROM PUBLIC, authenticated, anon;
GRANT EXECUTE ON FUNCTION app_private.staff_rehash_password(uuid, text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_account_link_facts(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_claim_invite_account(text, text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) TO cypressbound_app;

ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
