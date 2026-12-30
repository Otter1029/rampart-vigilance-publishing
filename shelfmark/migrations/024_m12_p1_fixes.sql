-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- P1 fixes after Milestone 12: one Clover merchant belongs to one store,
-- webhook routing uses that owner, and staff account deletion is transactional.
-- Staff login tables arrive in 030. Migration 040 finishes login removal and store closure.

CREATE TABLE IF NOT EXISTS public.store_clover_merchants (
  merchant_id text PRIMARY KEY CHECK (char_length(merchant_id) BETWEEN 1 AND 64),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, merchant_id)
);

CREATE INDEX IF NOT EXISTS idx_clover_merchants_store ON public.store_clover_merchants (store_id);

ALTER TABLE public.store_clover_merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_clover_merchants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_clover_merchants_read ON public.store_clover_merchants;
CREATE POLICY store_clover_merchants_read ON public.store_clover_merchants
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.is_store_member(store_id)
  );

GRANT SELECT ON public.store_clover_merchants TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_clover_merchants FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.store_clover_merchants FROM cypressbound_app, authenticated;

INSERT INTO public.store_clover_merchants (merchant_id, store_id)
SELECT owned.merchant_id, owned.store_id
  FROM (
    SELECT DISTINCT ON (d.merchant_id)
           d.merchant_id,
           d.store_id
      FROM public.store_clover_devices d
     ORDER BY d.merchant_id, d.created_at ASC, d.id ASC
  ) owned
ON CONFLICT (merchant_id) DO NOTHING;

UPDATE public.store_clover_devices d
   SET status = 'DISCONNECTED',
       updated_at = now()
 WHERE EXISTS (
   SELECT 1
     FROM public.store_clover_merchants m
    WHERE m.merchant_id = d.merchant_id
      AND m.store_id <> d.store_id
 );

ALTER TABLE public.account_deletion_requests
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE FUNCTION app_private.claim_clover_merchant(p_store_id uuid, p_merchant_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner uuid;
  merchant text;
BEGIN
  merchant := btrim(coalesce(p_merchant_id, ''));
  IF p_store_id IS NULL OR merchant = '' THEN
    RETURN 'invalid';
  END IF;

  INSERT INTO public.store_clover_merchants (merchant_id, store_id)
  VALUES (merchant, p_store_id)
  ON CONFLICT (merchant_id) DO NOTHING;

  SELECT m.store_id
    INTO owner
    FROM public.store_clover_merchants m
   WHERE m.merchant_id = merchant;

  IF owner IS NULL THEN
    RETURN 'invalid';
  END IF;
  IF owner = p_store_id THEN
    RETURN 'ok';
  END IF;
  RETURN 'taken';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.release_unused_clover_merchants(p_store_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  DELETE FROM public.store_clover_merchants m
   WHERE m.store_id = p_store_id
     AND NOT EXISTS (
       SELECT 1
         FROM public.store_clover_devices d
        WHERE d.store_id = m.store_id
          AND d.merchant_id = m.merchant_id
     );
$$;

CREATE OR REPLACE FUNCTION app_private.enforce_clover_merchant_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  claimed text;
BEGIN
  claimed := app_private.claim_clover_merchant(NEW.store_id, NEW.merchant_id);
  IF claimed <> 'ok' THEN
    RAISE EXCEPTION 'CLOVER_MERCHANT_TAKEN'
      USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS store_clover_devices_merchant_owner ON public.store_clover_devices;
CREATE TRIGGER store_clover_devices_merchant_owner
  BEFORE INSERT OR UPDATE OF store_id, merchant_id
  ON public.store_clover_devices
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_clover_merchant_owner();

CREATE OR REPLACE FUNCTION app_private.clover_webhook_target(p_merchant_id text)
RETURNS TABLE (
  store_id uuid,
  member_sub text,
  device_serial text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT owner.store_id, member.user_sub, device.device_serial
    FROM public.store_clover_merchants owner
    JOIN public.store_memberships member ON member.store_id = owner.store_id
    JOIN LATERAL (
      SELECT d.device_serial
        FROM public.store_clover_devices d
       WHERE d.store_id = owner.store_id
         AND d.merchant_id = owner.merchant_id
         AND d.status = 'ACTIVE'
       ORDER BY d.updated_at DESC, d.id DESC
       LIMIT 1
    ) device ON true
   WHERE owner.merchant_id = btrim(coalesce(p_merchant_id, ''))
     AND member.role IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK')
   ORDER BY CASE member.role WHEN 'OWNER' THEN 0 WHEN 'CO_OWNER_MANAGER' THEN 1 ELSE 2 END
   LIMIT 1;
$$;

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

REVOKE ALL ON FUNCTION app_private.claim_clover_merchant(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.release_unused_clover_merchants(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.enforce_clover_merchant_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.clover_webhook_target(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.execute_account_deletion(text, uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cypressbound_app') THEN
    GRANT EXECUTE ON FUNCTION app_private.claim_clover_merchant(uuid, text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.release_unused_clover_merchants(uuid) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.clover_webhook_target(text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.execute_account_deletion(text, uuid) TO cypressbound_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION app_private.claim_clover_merchant(uuid, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.release_unused_clover_merchants(uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.clover_webhook_target(text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.execute_account_deletion(text, uuid) TO authenticated;
  END IF;
END $$;
