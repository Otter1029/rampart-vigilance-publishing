-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Sale lines, receipt snapshots, and flagship widget origins for the live counter.

CREATE TABLE IF NOT EXISTS public.sale_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_ref text NOT NULL,
  catalog_item_id uuid,
  title text NOT NULL,
  sku text,
  qty integer NOT NULL CHECK (qty > 0),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents integer NOT NULL CHECK (line_total_cents >= 0),
  restocked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sale_lines_store_order ON public.sale_lines (store_id, order_ref);

CREATE TABLE IF NOT EXISTS public.sale_receipts (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_ref text NOT NULL,
  subtotal_cents integer NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents integer NOT NULL CHECK (tax_cents >= 0),
  total_cents integer NOT NULL CHECK (total_cents >= 0),
  cash_tendered_cents integer NOT NULL DEFAULT 0 CHECK (cash_tendered_cents >= 0),
  change_due_cents integer NOT NULL DEFAULT 0 CHECK (change_due_cents >= 0),
  tenders_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, order_ref)
);

ALTER TABLE public.sale_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sale_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_receipts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sale_lines_read ON public.sale_lines;
CREATE POLICY sale_lines_read ON public.sale_lines
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS sale_lines_write ON public.sale_lines;
CREATE POLICY sale_lines_write ON public.sale_lines
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS sale_receipts_read ON public.sale_receipts;
CREATE POLICY sale_receipts_read ON public.sale_receipts
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS sale_receipts_write ON public.sale_receipts;
CREATE POLICY sale_receipts_write ON public.sale_receipts
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_lines TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_receipts TO cypressbound_app, authenticated;
REVOKE ALL ON public.sale_lines FROM anon;
REVOKE ALL ON public.sale_receipts FROM anon;

UPDATE public.store_public_keys AS keys
   SET allowed_origins = (
     SELECT coalesce(array_agg(DISTINCT value), '{}')
       FROM unnest(
         keys.allowed_origins || ARRAY[
           'https://cypressbound.apps.grok.bot',
           'https://cypressbound.com',
           'https://www.cypressbound.com'
         ]::text[]
       ) AS value
   )
  FROM public.stores AS stores
 WHERE keys.store_id = stores.id
   AND stores.slug = 'the-printed-page-ingram'
   AND keys.is_active = true
   AND keys.revoked_at IS NULL;
