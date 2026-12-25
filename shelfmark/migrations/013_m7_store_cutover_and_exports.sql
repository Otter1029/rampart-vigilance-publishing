-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 7: live store cutover, marketplace catalog fields, webhook quarantine, and idempotent floor scans.

ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS online_list_price_cents integer;
ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS buyer_condition_note text;

ALTER TABLE public.catalog_items DROP CONSTRAINT IF EXISTS catalog_online_list_price_nonneg;
ALTER TABLE public.catalog_items ADD CONSTRAINT catalog_online_list_price_nonneg
  CHECK (online_list_price_cents IS NULL OR online_list_price_cents >= 0);

ALTER TABLE public.floor_scan_events ADD COLUMN IF NOT EXISTS client_scan_id text;
CREATE UNIQUE INDEX IF NOT EXISTS floor_scan_events_store_client_scan_uidx
  ON public.floor_scan_events (store_id, client_scan_id)
  WHERE client_scan_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.store_id_for_square_location(loc text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.stores WHERE square_location_id = loc LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION app_private.store_id_for_square_location(text) TO cypressbound_app, authenticated;

CREATE TABLE IF NOT EXISTS public.square_webhook_quarantine (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  square_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  square_location_id text,
  reason text NOT NULL CHECK (reason IN ('UNMAPPED_LOCATION', 'UNKNOWN_STORE', 'MALFORMED_ROUTING')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'MAPPED', 'DISMISSED')),
  mapped_store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS square_webhook_quarantine_status_idx
  ON public.square_webhook_quarantine (status, received_at DESC);
CREATE INDEX IF NOT EXISTS square_webhook_quarantine_store_idx
  ON public.square_webhook_quarantine (mapped_store_id, status);

ALTER TABLE public.square_webhook_quarantine ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_webhook_quarantine FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.square_webhook_quarantine TO cypressbound_app, authenticated;
REVOKE ALL ON public.square_webhook_quarantine FROM anon;

DROP POLICY IF EXISTS square_webhook_quarantine_ingest ON public.square_webhook_quarantine;
CREATE POLICY square_webhook_quarantine_ingest ON public.square_webhook_quarantine
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  )
  WITH CHECK (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  );

DROP POLICY IF EXISTS square_webhook_quarantine_staff ON public.square_webhook_quarantine;
CREATE POLICY square_webhook_quarantine_staff ON public.square_webhook_quarantine
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NOT NULL
    AND app_private.has_store_role(app_private.current_store_id(), ARRAY['OWNER', 'CO_OWNER_MANAGER'])
    AND (
      mapped_store_id = app_private.current_store_id()
      OR (
        mapped_store_id IS NULL
        AND (
          EXISTS (
            SELECT 1 FROM public.stores s
             WHERE s.id = app_private.current_store_id()
               AND s.is_flagship = true
          )
          OR EXISTS (
            SELECT 1 FROM public.stores s
             WHERE s.id = app_private.current_store_id()
               AND s.square_location_id IS NOT NULL
               AND s.square_location_id = square_webhook_quarantine.square_location_id
          )
        )
      )
    )
  )
  WITH CHECK (
    app_private.current_store_id() IS NOT NULL
    AND app_private.has_store_role(app_private.current_store_id(), ARRAY['OWNER', 'CO_OWNER_MANAGER'])
    AND (
      mapped_store_id IS NULL
      OR mapped_store_id = app_private.current_store_id()
    )
  );

DROP POLICY IF EXISTS square_webhook_events_tenant ON public.square_webhook_events;
CREATE POLICY square_webhook_events_tenant ON public.square_webhook_events
  FOR ALL TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id())
  WITH CHECK (
    store_id = app_private.current_store_id()
    OR (store_id IS NULL AND app_private.current_store_id() IS NULL)
  );

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
