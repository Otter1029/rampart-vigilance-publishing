-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- A pending invite at another store must not cancel the original store's unused link.
-- Keep the email lock on membership insert so a redeem that overlaps the insert
-- still cannot take over the account. Revoke unused links only when a seat is activated
-- and the account already has another active store.

CREATE OR REPLACE FUNCTION app_private.staff_revoke_store_links_on_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(NEW.user_sub));
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.staff_revoke_store_links_on_activation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  account uuid;
BEGIN
  IF coalesce(NEW.access_status, 'ACTIVE') IS DISTINCT FROM 'ACTIVE' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND coalesce(OLD.access_status, 'ACTIVE') = 'ACTIVE' THEN
    RETURN NEW;
  END IF;

  PERFORM app_private.staff_lock_email(app_private.staff_membership_lock_key(NEW.user_sub));

  IF EXISTS (
    SELECT 1
      FROM public.store_memberships m
     WHERE m.user_sub = NEW.user_sub
       AND m.store_id <> NEW.store_id
       AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
  ) THEN
    SELECT a.id INTO account
      FROM public.staff_accounts a
     WHERE a.user_sub = NEW.user_sub;
    IF account IS NOT NULL THEN
      PERFORM app_private.staff_revoke_account_tokens(account);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS staff_revoke_store_links_on_membership ON public.store_memberships;
CREATE TRIGGER staff_revoke_store_links_on_membership
AFTER INSERT ON public.store_memberships
FOR EACH ROW
EXECUTE PROCEDURE app_private.staff_revoke_store_links_on_membership();

DROP TRIGGER IF EXISTS staff_revoke_store_links_on_activation ON public.store_memberships;
CREATE TRIGGER staff_revoke_store_links_on_activation
AFTER INSERT OR UPDATE OF access_status ON public.store_memberships
FOR EACH ROW
EXECUTE PROCEDURE app_private.staff_revoke_store_links_on_activation();

CREATE OR REPLACE FUNCTION app_private.staff_consume_password_token(p_token_hash text, p_password_hash text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  token_row public.staff_auth_tokens%ROWTYPE;
  account_row public.staff_accounts%ROWTYPE;
  other_active integer;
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
      INTO other_active
      FROM public.store_memberships m
     WHERE m.user_sub = account_row.user_sub
       AND m.store_id <> token_row.store_id
       AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE';
    SELECT m.role, coalesce(m.access_status, 'ACTIVE')
      INTO here_role, here_status
      FROM public.store_memberships m
     WHERE m.user_sub = account_row.user_sub
       AND m.store_id = token_row.store_id;
    signed_in := account_row.password_hash IS NOT NULL
      OR EXISTS (SELECT 1 FROM public.staff_sessions s WHERE s.account_id = account_row.id);

    IF other_active > 0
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

REVOKE ALL ON FUNCTION app_private.staff_revoke_store_links_on_membership() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_revoke_store_links_on_activation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_consume_password_token(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.staff_consume_password_token(text, text) TO cypressbound_app;
