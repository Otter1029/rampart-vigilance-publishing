-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 13: wholesale settings, box receiving, special orders, and partner links.

CREATE TABLE IF NOT EXISTS public.store_wholesale_settings (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  ingram_account_number text,
  store_san text,
  bookshop_org_url text,
  libro_fm_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.shipment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  po_id uuid REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  carton_number text,
  vendor_name text,
  received_by_sub text NOT NULL,
  received_by_name text,
  total_expected integer NOT NULL DEFAULT 0 CHECK (total_expected >= 0),
  total_received integer NOT NULL DEFAULT 0 CHECK (total_received >= 0),
  shortage_count integer NOT NULL DEFAULT 0 CHECK (shortage_count >= 0),
  overage_count integer NOT NULL DEFAULT 0 CHECK (overage_count >= 0),
  matched_special_orders integer NOT NULL DEFAULT 0 CHECK (matched_special_orders >= 0),
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.shipment_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  receipt_id uuid NOT NULL REFERENCES public.shipment_receipts(id) ON DELETE CASCADE,
  isbn_13 text,
  title text,
  expected_qty integer NOT NULL DEFAULT 0 CHECK (expected_qty >= 0),
  received_qty integer NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  catalog_item_id uuid,
  special_order_matched boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.special_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_number text NOT NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 120),
  customer_contact text NOT NULL CHECK (char_length(customer_contact) BETWEEN 3 AND 160),
  isbn_13 text,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  author text,
  qty integer NOT NULL DEFAULT 1 CHECK (qty > 0),
  order_kind text NOT NULL DEFAULT 'SPECIAL_ORDER' CHECK (order_kind IN ('SPECIAL_ORDER', 'PRE_ORDER')),
  release_date date,
  deposit_cents integer NOT NULL DEFAULT 0 CHECK (deposit_cents >= 0),
  po_id uuid REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'ORDERED', 'ARRIVED', 'READY_FOR_PICKUP', 'PICKED_UP', 'CANCELLED')),
  arrival_notified_at timestamptz,
  notes text,
  created_by_sub text NOT NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, order_number)
);

CREATE INDEX IF NOT EXISTS idx_shipment_receipts_store_received
  ON public.shipment_receipts (store_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipment_receipt_lines_receipt
  ON public.shipment_receipt_lines (store_id, receipt_id);
CREATE INDEX IF NOT EXISTS idx_special_orders_store_status
  ON public.special_orders (store_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_special_orders_store_isbn
  ON public.special_orders (store_id, isbn_13);

ALTER TABLE public.store_wholesale_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_wholesale_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_receipt_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.special_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_orders FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_wholesale_settings_read ON public.store_wholesale_settings;
CREATE POLICY store_wholesale_settings_read ON public.store_wholesale_settings
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.is_store_member(store_id)
      OR current_setting('app.current_role', true) = 'PUBLIC'
    )
  );

DROP POLICY IF EXISTS store_wholesale_settings_write ON public.store_wholesale_settings;
CREATE POLICY store_wholesale_settings_write ON public.store_wholesale_settings
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS shipment_receipts_read ON public.shipment_receipts;
CREATE POLICY shipment_receipts_read ON public.shipment_receipts
  FOR SELECT TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id() AND app_private.is_store_member(store_id));

DROP POLICY IF EXISTS shipment_receipts_write ON public.shipment_receipts;
CREATE POLICY shipment_receipts_write ON public.shipment_receipts
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS shipment_receipt_lines_read ON public.shipment_receipt_lines;
CREATE POLICY shipment_receipt_lines_read ON public.shipment_receipt_lines
  FOR SELECT TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id() AND app_private.is_store_member(store_id));

DROP POLICY IF EXISTS shipment_receipt_lines_write ON public.shipment_receipt_lines;
CREATE POLICY shipment_receipt_lines_write ON public.shipment_receipt_lines
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS special_orders_read ON public.special_orders;
CREATE POLICY special_orders_read ON public.special_orders
  FOR SELECT TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id() AND app_private.is_store_member(store_id));

DROP POLICY IF EXISTS special_orders_write ON public.special_orders;
CREATE POLICY special_orders_write ON public.special_orders
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_wholesale_settings TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipment_receipts TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipment_receipt_lines TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.special_orders TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_wholesale_settings FROM anon;
REVOKE ALL ON public.shipment_receipts FROM anon;
REVOKE ALL ON public.shipment_receipt_lines FROM anon;
REVOKE ALL ON public.special_orders FROM anon;
