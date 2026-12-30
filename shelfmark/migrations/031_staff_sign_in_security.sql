-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Per-store staff access, pending invites, and tenant-scoped auth tables.
-- Server-only lookups stay in SECURITY DEFINER functions with a fixed search_path.

ALTER TABLE public.store_memberships
  ADD COLUMN IF NOT EXISTS access_status text NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE public.store_memberships
  DROP CONSTRAINT IF EXISTS store_memberships_access_status_check;
ALTER TABLE public.store_memberships
  ADD CONSTRAINT store_memberships_access_status_check
  CHECK (access_status IN ('PENDING', 'ACTIVE', 'DISABLED'));

ALTER TABLE public.staff_sessions
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE;

ALTER TABLE public.staff_auth_tokens
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE;

ALTER TABLE public.staff_mail_outbox
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

ALTER TABLE public.auth_refresh_tokens
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_staff_sessions_store ON public.staff_sessions (store_id);
CREATE INDEX IF NOT EXISTS idx_staff_auth_tokens_store ON public.staff_auth_tokens (store_id);
CREATE INDEX IF NOT EXISTS idx_staff_mail_outbox_store ON public.staff_mail_outbox (store_id);
CREATE INDEX IF NOT EXISTS idx_auth_refresh_tokens_store ON public.auth_refresh_tokens (user_sub, store_id);

DROP POLICY IF EXISTS staff_accounts_server ON public.staff_accounts;
DROP POLICY IF EXISTS staff_sessions_server ON public.staff_sessions;
DROP POLICY IF EXISTS staff_auth_tokens_server ON public.staff_auth_tokens;
DROP POLICY IF EXISTS staff_mail_outbox_server ON public.staff_mail_outbox;
DROP POLICY IF EXISTS staff_accounts_read ON public.staff_accounts;
DROP POLICY IF EXISTS staff_sessions_owner ON public.staff_sessions;
DROP POLICY IF EXISTS staff_mail_outbox_tenant ON public.staff_mail_outbox;
DROP POLICY IF EXISTS staff_invites_tenant ON public.staff_invites;

CREATE POLICY staff_accounts_read ON public.staff_accounts
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    user_sub = app_private.current_user_sub()
    OR EXISTS (
      SELECT 1
        FROM public.store_memberships viewer
        JOIN public.store_memberships member
          ON member.store_id = viewer.store_id
         AND member.user_sub = staff_accounts.user_sub
       WHERE viewer.user_sub = app_private.current_user_sub()
         AND viewer.role IN ('OWNER', 'CO_OWNER_MANAGER')
         AND coalesce(viewer.access_status, 'ACTIVE') = 'ACTIVE'
         AND (
           app_private.current_store_id() IS NULL
           OR viewer.store_id = app_private.current_store_id()
         )
    )
  );

CREATE POLICY staff_sessions_owner ON public.staff_sessions
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_accounts a
       WHERE a.id = staff_sessions.account_id
         AND a.user_sub = app_private.current_user_sub()
    )
  );

CREATE POLICY staff_mail_outbox_tenant ON public.staff_mail_outbox
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id IS NOT NULL
    AND store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

CREATE POLICY staff_invites_tenant ON public.staff_invites
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

REVOKE INSERT, UPDATE, DELETE ON public.staff_accounts FROM cypressbound_app, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.staff_sessions FROM cypressbound_app, authenticated;
REVOKE ALL ON public.staff_auth_tokens FROM cypressbound_app, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.staff_mail_outbox FROM cypressbound_app, authenticated;
GRANT SELECT ON public.staff_accounts TO cypressbound_app, authenticated;
GRANT SELECT ON public.staff_sessions TO cypressbound_app, authenticated;
GRANT SELECT ON public.staff_mail_outbox TO cypressbound_app, authenticated;

CREATE OR REPLACE FUNCTION app_private.ensure_flagship_owner_staff()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_sub text;
  owner_name text;
BEGIN
  SELECT m.user_sub, m.display_name
    INTO owner_sub, owner_name
    FROM public.store_memberships m
    JOIN public.stores s ON s.id = m.store_id
   WHERE s.is_flagship = true
     AND m.role = 'OWNER'
     AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
   ORDER BY m.created_at
   LIMIT 1;
  IF owner_sub IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.store_memberships
     SET display_name = NULL, updated_at = now()
   WHERE lower(coalesce(display_name, '')) = 'dev viewer';
  UPDATE public.staff_accounts
     SET display_name = NULL, updated_at = now()
   WHERE lower(coalesce(display_name, '')) = 'dev viewer';

  IF EXISTS (
    SELECT 1 FROM public.staff_accounts a
     WHERE a.user_sub = owner_sub OR a.email = 'thursday7854@aol.com'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.staff_accounts (email, user_sub, display_name, status)
  VALUES (
    'thursday7854@aol.com',
    owner_sub,
    NULLIF(btrim(coalesce(owner_name, '')), ''),
    'ACTIVE'
  );
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_account_by_email(p_email text)
RETURNS TABLE (
  id uuid,
  email text,
  user_sub text,
  display_name text,
  password_hash text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, a.password_hash, a.status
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
  password_hash text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, a.password_hash, a.status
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
  password_hash text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.email, a.user_sub, a.display_name, a.password_hash, a.status
    FROM public.staff_sessions s
    JOIN public.staff_accounts a ON a.id = s.account_id
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_has_active_membership(p_user_sub text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION app_private.staff_membership_active(p_user_sub text, p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND m.store_id = p_store_id
       AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION app_private.staff_insert_account(p_email text, p_user_sub text, p_display_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  account_id uuid;
BEGIN
  INSERT INTO public.staff_accounts (email, user_sub, display_name, status)
  VALUES (lower(btrim(p_email)), p_user_sub, nullif(btrim(coalesce(p_display_name, '')), ''), 'ACTIVE')
  ON CONFLICT (email) DO NOTHING
  RETURNING id INTO account_id;
  IF account_id IS NULL THEN
    SELECT a.id INTO account_id FROM public.staff_accounts a WHERE a.email = lower(btrim(p_email));
  END IF;
  RETURN account_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_issue_session(p_account_id uuid, p_token_hash text, p_days integer, p_store_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  INSERT INTO public.staff_sessions (account_id, token_hash, expires_at, store_id)
  VALUES (p_account_id, p_token_hash, now() + make_interval(days => greatest(p_days, 1)), p_store_id);
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_session_token(p_token_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE public.staff_sessions
     SET revoked_at = now()
   WHERE token_hash = p_token_hash
     AND revoked_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_account_access(p_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_sub text;
BEGIN
  SELECT user_sub INTO member_sub FROM public.staff_accounts WHERE id = p_account_id;
  UPDATE public.staff_sessions
     SET revoked_at = now()
   WHERE account_id = p_account_id
     AND revoked_at IS NULL;
  IF member_sub IS NOT NULL THEN
    UPDATE public.auth_refresh_tokens
       SET revoked_at = coalesce(revoked_at, now()),
           revoke_reason = coalesce(revoke_reason, 'ADMIN')
     WHERE user_sub = member_sub
       AND revoked_at IS NULL;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_store_access(p_user_sub text, p_store_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member_account_id uuid;
  other_active boolean;
BEGIN
  SELECT a.id INTO member_account_id FROM public.staff_accounts a WHERE a.user_sub = p_user_sub;
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
     WHERE m.user_sub = p_user_sub
       AND m.store_id <> p_store_id
       AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
  ) INTO other_active;

  IF member_account_id IS NOT NULL THEN
    UPDATE public.staff_sessions
       SET revoked_at = now()
     WHERE staff_sessions.account_id = member_account_id
       AND revoked_at IS NULL
       AND (
         store_id = p_store_id
         OR (store_id IS NULL AND NOT other_active)
       );
  END IF;

  UPDATE public.auth_refresh_tokens
     SET revoked_at = coalesce(revoked_at, now()),
         revoke_reason = coalesce(revoke_reason, 'ADMIN')
   WHERE user_sub = p_user_sub
     AND revoked_at IS NULL
     AND (
       store_id = p_store_id
       OR (store_id IS NULL AND NOT other_active)
     );
END;
$$;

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
     AND purpose = p_purpose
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

CREATE OR REPLACE FUNCTION app_private.staff_set_password(p_account_id uuid, p_password_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.staff_accounts
     SET password_hash = p_password_hash,
         password_set_at = now(),
         updated_at = now()
   WHERE id = p_account_id
     AND status = 'ACTIVE';
  PERFORM app_private.staff_revoke_account_access(p_account_id);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_enqueue_mail(p_store_id uuid, p_to text, p_subject text, p_body text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  INSERT INTO public.staff_mail_outbox (store_id, to_email, subject, body_text)
  VALUES (p_store_id, p_to, p_subject, p_body);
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
  UPDATE public.store_memberships
     SET role = p_role,
         display_name = coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), display_name),
         access_status = 'PENDING',
         updated_at = now()
   WHERE store_id = p_store_id
     AND user_sub = p_user_sub
     AND role <> 'OWNER';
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
    SET role = excluded.role, email = excluded.email;
$$;

REVOKE ALL ON FUNCTION app_private.ensure_flagship_owner_staff() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_account_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_account_by_sub(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_read_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_has_active_membership(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_membership_active(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_insert_account(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_issue_session(uuid, text, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_session_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_account_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_store_access(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_issue_token(uuid, text, text, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_consume_password_token(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_set_password(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_enqueue_mail(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_record_invite(uuid, uuid, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_private.ensure_flagship_owner_staff() TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_account_by_email(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_account_by_sub(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_read_session(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_has_active_membership(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_membership_active(text, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_insert_account(text, text, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_issue_session(uuid, text, integer, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_revoke_session_token(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_revoke_account_access(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_revoke_store_access(text, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_issue_token(uuid, text, text, integer, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_consume_password_token(text, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_set_password(uuid, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_enqueue_mail(uuid, text, text, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_upsert_pending_invite(uuid, text, text, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_record_invite(uuid, uuid, text, text, text) TO cypressbound_app, authenticated;
