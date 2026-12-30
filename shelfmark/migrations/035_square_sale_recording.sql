-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Record Square counter sales and refunds, map The Printed Page Main, and keep webhook writes inside each store.

UPDATE public.stores
   SET square_location_id = 'L0RATPV4R8C7M',
       updated_at = now()
 WHERE slug = 'the-printed-page-ingram';

ALTER TABLE public.sale_lines ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE public.sale_lines ADD COLUMN IF NOT EXISTS review_note text;

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_square_payment_uidx
  ON public.payment_transactions (store_id, provider_payment_id)
  WHERE provider = 'SQUARE' AND provider_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.square_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  square_refund_id text NOT NULL,
  square_payment_id text NOT NULL,
  order_ref text,
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  restocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, square_refund_id)
);

CREATE TABLE IF NOT EXISTS public.square_order_snapshots (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  square_order_id text NOT NULL,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  returns jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, square_order_id)
);

ALTER TABLE public.square_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_refunds FORCE ROW LEVEL SECURITY;
ALTER TABLE public.square_order_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_order_snapshots FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.square_refunds, public.square_order_snapshots TO cypressbound_app, authenticated;
REVOKE ALL ON public.square_refunds FROM anon;
REVOKE ALL ON public.square_order_snapshots FROM anon;

CREATE OR REPLACE FUNCTION app_private.is_square_webhook(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT p_store_id IS NOT NULL
     AND p_store_id = app_private.current_store_id()
     AND current_setting('app.current_role', true) = 'SQUARE_WEBHOOK'
$$;

REVOKE ALL ON FUNCTION app_private.is_square_webhook(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.is_square_webhook(uuid) TO cypressbound_app, authenticated;

DROP POLICY IF EXISTS sale_lines_square_webhook ON public.sale_lines;
CREATE POLICY sale_lines_square_webhook ON public.sale_lines
  FOR ALL TO cypressbound_app, authenticated
  USING (app_private.is_square_webhook(store_id))
  WITH CHECK (app_private.is_square_webhook(store_id));

DROP POLICY IF EXISTS sale_receipts_square_webhook ON public.sale_receipts;
CREATE POLICY sale_receipts_square_webhook ON public.sale_receipts
  FOR ALL TO cypressbound_app, authenticated
  USING (app_private.is_square_webhook(store_id))
  WITH CHECK (app_private.is_square_webhook(store_id));

DROP POLICY IF EXISTS payment_transactions_square_webhook ON public.payment_transactions;
CREATE POLICY payment_transactions_square_webhook ON public.payment_transactions
  FOR ALL TO cypressbound_app, authenticated
  USING (app_private.is_square_webhook(store_id))
  WITH CHECK (app_private.is_square_webhook(store_id));

DROP POLICY IF EXISTS square_refunds_tenant ON public.square_refunds;
CREATE POLICY square_refunds_tenant ON public.square_refunds
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.is_store_member(store_id)
      OR app_private.is_square_webhook(store_id)
    )
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND (
      app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
      OR app_private.is_square_webhook(store_id)
    )
  );

DROP POLICY IF EXISTS square_order_snapshots_tenant ON public.square_order_snapshots;
CREATE POLICY square_order_snapshots_tenant ON public.square_order_snapshots
  FOR ALL TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id())
  WITH CHECK (store_id = app_private.current_store_id());

CREATE OR REPLACE FUNCTION app_private.quarantine_square_webhook(
  p_event_id text,
  p_event_type text,
  p_location_id text,
  p_reason text,
  p_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RETURN;
  END IF;
  IF p_reason NOT IN ('UNMAPPED_LOCATION', 'UNKNOWN_STORE', 'MALFORMED_ROUTING') THEN
    RAISE EXCEPTION 'Unknown quarantine reason';
  END IF;
  INSERT INTO public.square_webhook_quarantine (
    square_event_id, event_type, square_location_id, reason, payload, status, store_id
  ) VALUES (
    p_event_id, coalesce(p_event_type, 'unknown'), p_location_id, p_reason, coalesce(p_payload, '{}'::jsonb), 'OPEN', null
  )
  ON CONFLICT (square_event_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.square_webhook_quarantined(p_event_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.square_webhook_quarantine WHERE square_event_id = p_event_id
  );
$$;

REVOKE ALL ON FUNCTION app_private.quarantine_square_webhook(text, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.square_webhook_quarantined(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.store_id_for_square_location(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.quarantine_square_webhook(text, text, text, text, jsonb) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.square_webhook_quarantined(text) TO cypressbound_app, authenticated;
