-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 12: Clover REST Pay Display devices, webhook replay protection,
-- staff PIN quick-switch, and least-privilege public gift-card balance lookup.

CREATE OR REPLACE FUNCTION public.app_current_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.current_store_id();
$$;

DO $$
DECLARE
  con text;
BEGIN
  FOR con IN
    SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'store_payment_providers'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%provider%'
  LOOP
    EXECUTE format('ALTER TABLE public.store_payment_providers DROP CONSTRAINT %I', con);
  END LOOP;
  FOR con IN
    SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'payment_transactions'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%provider%'
  LOOP
    EXECUTE format('ALTER TABLE public.payment_transactions DROP CONSTRAINT %I', con);
  END LOOP;
END $$;

ALTER TABLE public.store_payment_providers
  ADD CONSTRAINT store_payment_providers_provider_check
  CHECK (provider IN ('SQUARE', 'STRIPE_CONNECT', 'EXTERNAL_TERMINAL', 'CLOVER_REST_PAY'));

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_provider_check
  CHECK (provider IN ('SQUARE', 'STRIPE_CONNECT', 'EXTERNAL_TERMINAL', 'CLOVER_REST_PAY', 'CASH', 'GIFT_CARD', 'STORE_CREDIT'));

CREATE TABLE IF NOT EXISTS public.store_clover_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  device_label text NOT NULL CHECK (char_length(device_label) BETWEEN 1 AND 80),
  merchant_id text NOT NULL CHECK (char_length(merchant_id) BETWEEN 1 AND 64),
  device_serial text NOT NULL CHECK (char_length(device_serial) BETWEEN 1 AND 64),
  environment text NOT NULL DEFAULT 'SANDBOX' CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  token_ciphertext text NOT NULL,
  token_hint text NOT NULL CHECK (char_length(token_hint) BETWEEN 1 AND 8),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISCONNECTED')),
  last_ping_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, device_serial)
);

CREATE TABLE IF NOT EXISTS public.clover_webhook_events (
  event_id text PRIMARY KEY CHECK (char_length(event_id) BETWEEN 1 AND 120),
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 80),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.store_staff_pins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_sub text NOT NULL CHECK (char_length(user_sub) BETWEEN 1 AND 160),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  role text NOT NULL CHECK (role IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK')),
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_sub)
);

CREATE INDEX IF NOT EXISTS idx_clover_devices_store ON public.store_clover_devices (store_id, status);
CREATE INDEX IF NOT EXISTS idx_staff_pins_store ON public.store_staff_pins (store_id, active);

ALTER TABLE public.store_clover_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_clover_devices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clover_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clover_webhook_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_staff_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_staff_pins FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_clover_devices_read ON public.store_clover_devices;
CREATE POLICY store_clover_devices_read ON public.store_clover_devices
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS store_clover_devices_write ON public.store_clover_devices;
CREATE POLICY store_clover_devices_write ON public.store_clover_devices
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS clover_webhook_events_read ON public.clover_webhook_events;
CREATE POLICY clover_webhook_events_read ON public.clover_webhook_events
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS store_staff_pins_read ON public.store_staff_pins;
CREATE POLICY store_staff_pins_read ON public.store_staff_pins
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS store_staff_pins_write ON public.store_staff_pins;
CREATE POLICY store_staff_pins_write ON public.store_staff_pins
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = public.app_current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_clover_devices TO cypressbound_app, authenticated;
GRANT SELECT ON public.clover_webhook_events TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_staff_pins TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_clover_devices FROM anon;
REVOKE ALL ON public.clover_webhook_events FROM anon;
REVOKE ALL ON public.store_staff_pins FROM anon;

CREATE OR REPLACE FUNCTION app_private.store_id_for_public_web_address(p_web_address text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id
    FROM public.stores s
   WHERE s.slug = p_web_address
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.public_gift_card_balance(p_store_slug text, p_code_hash text)
RETURNS TABLE (
  status text,
  current_balance_cents integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT g.status, g.current_balance_cents
    FROM public.gift_cards g
    JOIN public.stores s ON s.id = g.store_id
   WHERE s.slug = p_store_slug
     AND g.code_hash = p_code_hash
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.claim_clover_webhook_event(
  p_event_id text,
  p_store_id uuid,
  p_event_type text,
  p_payload jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  inserted text;
BEGIN
  IF p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RETURN false;
  END IF;
  INSERT INTO public.clover_webhook_events (event_id, store_id, event_type, payload)
  VALUES (p_event_id, p_store_id, coalesce(nullif(btrim(p_event_type), ''), 'unknown'), coalesce(p_payload, '{}'::jsonb))
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id INTO inserted;
  RETURN inserted IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.mark_clover_webhook_processed(p_event_id text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE public.clover_webhook_events
     SET processed_at = coalesce(processed_at, now())
   WHERE event_id = p_event_id;
$$;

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
  SELECT d.store_id, m.user_sub, d.device_serial
    FROM public.store_clover_devices d
    JOIN public.store_memberships m ON m.store_id = d.store_id
   WHERE d.merchant_id = p_merchant_id
     AND d.status = 'ACTIVE'
     AND m.role IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK')
   ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'CO_OWNER_MANAGER' THEN 1 ELSE 2 END
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.record_staff_pin_attempt(p_user_sub text, p_success boolean)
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
  store uuid;
BEGIN
  store := app_private.current_store_id();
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

  IF pin_row.locked_until IS NOT NULL AND pin_row.locked_until > now() THEN
    locked := true;
    failed_attempts := pin_row.failed_attempts;
    locked_until := pin_row.locked_until;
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
    locked := false;
    failed_attempts := 0;
    locked_until := NULL;
    display_name := pin_row.display_name;
    role := pin_row.role;
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.store_staff_pins
     SET failed_attempts = pin_row.failed_attempts + 1,
         locked_until = CASE
           WHEN pin_row.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
           ELSE pin_row.locked_until
         END,
         updated_at = now()
   WHERE id = pin_row.id
   RETURNING public.store_staff_pins.failed_attempts, public.store_staff_pins.locked_until
        INTO failed_attempts, locked_until;

  locked := locked_until IS NOT NULL AND locked_until > now();
  display_name := pin_row.display_name;
  role := pin_row.role;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.app_current_store_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.store_id_for_public_web_address(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.public_gift_card_balance(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.claim_clover_webhook_event(text, uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.mark_clover_webhook_processed(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.clover_webhook_target(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.record_staff_pin_attempt(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.stripe_connect_payment_target(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.gift_card_public_balance(uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cypressbound_app') THEN
    GRANT EXECUTE ON FUNCTION public.app_current_store_id() TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.store_id_for_public_web_address(text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.public_gift_card_balance(text, text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.claim_clover_webhook_event(text, uuid, text, jsonb) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.mark_clover_webhook_processed(text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.clover_webhook_target(text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.record_staff_pin_attempt(text, boolean) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.stripe_connect_payment_target(text) TO cypressbound_app;
    GRANT EXECUTE ON FUNCTION app_private.gift_card_public_balance(uuid, text) TO cypressbound_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.app_current_store_id() TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.store_id_for_public_web_address(text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.public_gift_card_balance(text, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.claim_clover_webhook_event(text, uuid, text, jsonb) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.mark_clover_webhook_processed(text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.clover_webhook_target(text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.record_staff_pin_attempt(text, boolean) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.stripe_connect_payment_target(text) TO authenticated;
    GRANT EXECUTE ON FUNCTION app_private.gift_card_public_balance(uuid, text) TO authenticated;
  END IF;
END $$;

INSERT INTO public.store_payment_providers (
  store_id, provider, is_default, is_enabled, mode, platform_fee_bps, platform_fee_fixed_cts
)
SELECT s.id, 'CLOVER_REST_PAY', false, true, 'SANDBOX', 0, 0
  FROM public.stores s
 WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id, provider) DO NOTHING;
