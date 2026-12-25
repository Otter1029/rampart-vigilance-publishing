-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Redeem-time link checks, per-email locks, token revocation, PIN lock isolation,
-- and same-store invite conflicts.

ALTER TABLE public.staff_auth_tokens
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

CREATE OR REPLACE FUNCTION app_private.staff_lock_email(p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(lower(btrim(coalesce(p_email, '')))));
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_token_email(p_token_hash text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.email
    FROM public.staff_auth_tokens t
    JOIN public.staff_accounts a ON a.id = t.account_id
   WHERE t.token_hash = p_token_hash;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_account_email(p_account_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT email FROM public.staff_accounts WHERE id = p_account_id;
$$;

DROP FUNCTION IF EXISTS app_private.staff_token_redeem_facts(text);

CREATE FUNCTION app_private.staff_token_redeem_facts(p_token_hash text)
RETURNS TABLE (
  email text,
  user_sub text,
  store_id uuid,
  purpose text,
  usable boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.email,
         a.user_sub,
         t.store_id,
         t.purpose,
         (t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now()) AS usable
    FROM public.staff_auth_tokens t
    JOIN public.staff_accounts a ON a.id = t.account_id
   WHERE t.token_hash = p_token_hash;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_account_tokens(p_account_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE public.staff_auth_tokens
     SET revoked_at = coalesce(revoked_at, now()),
         used_at = coalesce(used_at, now())
   WHERE account_id = p_account_id
     AND used_at IS NULL
     AND revoked_at IS NULL;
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
  SELECT a.id INTO account
    FROM public.staff_accounts a
   WHERE a.user_sub = NEW.user_sub;
  IF account IS NOT NULL THEN
    PERFORM app_private.staff_revoke_account_tokens(account);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS staff_revoke_store_links_on_membership ON public.store_memberships;
CREATE TRIGGER staff_revoke_store_links_on_membership
AFTER INSERT ON public.store_memberships
FOR EACH ROW
EXECUTE PROCEDURE app_private.staff_revoke_store_links_on_membership();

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
DECLARE
  account_email text;
BEGIN
  IF p_purpose NOT IN ('RESET', 'INVITE') THEN
    RAISE EXCEPTION 'invalid token purpose';
  END IF;
  SELECT email INTO account_email FROM public.staff_accounts WHERE id = p_account_id;
  PERFORM app_private.staff_lock_email(account_email);
  PERFORM 1 FROM public.staff_accounts WHERE id = p_account_id FOR UPDATE;
  UPDATE public.staff_auth_tokens
     SET revoked_at = coalesce(revoked_at, now()),
         used_at = coalesce(used_at, now())
   WHERE account_id = p_account_id
     AND used_at IS NULL
     AND revoked_at IS NULL;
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
  account_row public.staff_accounts%ROWTYPE;
  membership_count integer;
  here_role text;
  here_status text;
  signed_in boolean;
  claimed uuid;
BEGIN
  SELECT a.email
    INTO account_row.email
    FROM public.staff_auth_tokens t
    JOIN public.staff_accounts a ON a.id = t.account_id
   WHERE t.token_hash = p_token_hash;
  IF account_row.email IS NULL THEN
    RETURN 'invalid';
  END IF;
  PERFORM app_private.staff_lock_email(account_row.email);

  SELECT *
    INTO token_row
    FROM public.staff_auth_tokens
   WHERE token_hash = p_token_hash
   FOR UPDATE;
  IF token_row.id IS NULL
     OR token_row.used_at IS NOT NULL
     OR token_row.revoked_at IS NOT NULL
     OR token_row.expires_at <= now() THEN
    RETURN 'invalid';
  END IF;

  SELECT *
    INTO account_row
    FROM public.staff_accounts
   WHERE id = token_row.account_id
   FOR UPDATE;
  IF account_row.id IS NULL OR account_row.status IS DISTINCT FROM 'ACTIVE' THEN
    RETURN 'invalid';
  END IF;

  PERFORM 1
    FROM public.store_memberships m
   WHERE m.user_sub = account_row.user_sub
   FOR UPDATE;

  SELECT *
    INTO token_row
    FROM public.staff_auth_tokens
   WHERE id = token_row.id
   FOR UPDATE;
  IF token_row.used_at IS NOT NULL OR token_row.revoked_at IS NOT NULL OR token_row.expires_at <= now() THEN
    RETURN 'invalid';
  END IF;

  IF token_row.store_id IS NOT NULL THEN
    SELECT count(*)::integer
      INTO membership_count
      FROM public.store_memberships m
     WHERE m.user_sub = account_row.user_sub;
    SELECT m.role, coalesce(m.access_status, 'ACTIVE')
      INTO here_role, here_status
      FROM public.store_memberships m
     WHERE m.user_sub = account_row.user_sub
       AND m.store_id = token_row.store_id;
    signed_in := account_row.password_hash IS NOT NULL
      OR EXISTS (SELECT 1 FROM public.staff_sessions s WHERE s.account_id = account_row.id);

    IF membership_count IS DISTINCT FROM 1
       OR here_role IS NULL
       OR here_status = 'DISABLED'
       OR (token_row.purpose = 'INVITE' AND signed_in)
       OR (token_row.purpose = 'RESET' AND here_role IS DISTINCT FROM 'CLERK')
       OR (here_role IN ('OWNER', 'CO_OWNER_MANAGER') AND (token_row.purpose IS DISTINCT FROM 'INVITE' OR signed_in))
    THEN
      UPDATE public.staff_auth_tokens
         SET revoked_at = coalesce(revoked_at, now()),
             used_at = coalesce(used_at, now())
       WHERE id = token_row.id
         AND used_at IS NULL
         AND revoked_at IS NULL;
      RETURN 'blocked';
    END IF;
  END IF;

  UPDATE public.staff_auth_tokens
     SET used_at = now()
   WHERE id = token_row.id
     AND used_at IS NULL
     AND revoked_at IS NULL
     AND expires_at > now()
  RETURNING id INTO claimed;
  IF claimed IS NULL THEN
    RETURN 'invalid';
  END IF;

  UPDATE public.staff_auth_tokens
     SET revoked_at = coalesce(revoked_at, now()),
         used_at = coalesce(used_at, now())
   WHERE account_id = token_row.account_id
     AND id <> token_row.id
     AND used_at IS NULL
     AND revoked_at IS NULL;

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
       AND user_sub = account_row.user_sub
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
     AND m.user_sub = p_user_sub
   FOR UPDATE;

  IF member_role = 'OWNER' THEN
    RETURN 'owner';
  END IF;
  IF member_role IS NULL THEN
    BEGIN
      INSERT INTO public.store_memberships (user_sub, store_id, role, display_name, access_status)
      VALUES (p_user_sub, p_store_id, p_role, nullif(btrim(coalesce(p_display_name, '')), ''), 'PENDING');
      RETURN 'pending';
    EXCEPTION WHEN unique_violation THEN
      SELECT m.role, coalesce(m.access_status, 'ACTIVE')
        INTO member_role, member_status
        FROM public.store_memberships m
       WHERE m.store_id = p_store_id
         AND m.user_sub = p_user_sub;
    END;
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
  global_limit integer;
  pin_lock_expired boolean;
  device_lock_expired boolean;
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

  global_limit := CASE WHEN pin_row.role IN ('OWNER', 'CO_OWNER_MANAGER') THEN 20 ELSE 5 END;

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
    failed_attempts := pin_row.failed_attempts;
    locked_until := coalesce(
      CASE WHEN pin_row.locked_until > now() THEN pin_row.locked_until END,
      device_row.locked_until
    );
    display_name := pin_row.display_name;
    role := pin_row.role;
    RETURN NEXT;
    RETURN;
  END IF;

  pin_lock_expired := pin_row.locked_until IS NOT NULL AND pin_row.locked_until <= now();
  device_lock_expired := device IS NOT NULL AND device_row.locked_until IS NOT NULL AND device_row.locked_until <= now();

  IF p_success THEN
    IF pin_lock_expired THEN
      UPDATE public.store_staff_pins
         SET failed_attempts = 0,
             locked_until = NULL,
             updated_at = now()
       WHERE id = pin_row.id
         AND store_id = store
         AND user_sub = p_user_sub;
      pin_row.failed_attempts := 0;
    END IF;
    IF device_lock_expired THEN
      UPDATE public.staff_pin_device_locks
         SET failed_attempts = 0,
             locked_until = NULL,
             updated_at = now()
       WHERE store_id = store
         AND user_sub = p_user_sub
         AND device_key = device;
    END IF;
    locked := false;
    failed_attempts := pin_row.failed_attempts;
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
          INTO device_row.failed_attempts, device_row.locked_until;
  END IF;

  UPDATE public.store_staff_pins
     SET failed_attempts = pin_row.failed_attempts + 1,
         locked_until = CASE
           WHEN pin_row.failed_attempts + 1 >= global_limit THEN now() + interval '15 minutes'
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
    OR (device_row.locked_until IS NOT NULL AND device_row.locked_until > now());
  locked_until := coalesce(
    CASE WHEN pin_row.locked_until > now() THEN pin_row.locked_until END,
    CASE WHEN device_row.locked_until > now() THEN device_row.locked_until END
  );
  display_name := pin_row.display_name;
  role := pin_row.role;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION app_private.staff_lock_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_token_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_account_email(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_token_redeem_facts(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_account_tokens(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_store_links_on_membership() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_issue_token(uuid, text, text, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_consume_password_token(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.staff_lock_email(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_token_email(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_account_email(uuid) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_token_redeem_facts(text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_revoke_account_tokens(uuid) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_issue_token(uuid, text, text, integer, uuid) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_consume_password_token(text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text, text) TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.record_staff_pin_attempt(text, boolean, text) TO cypressbound_app;
