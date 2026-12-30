-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 8: pricing recommendations, reorder rules, and reversible markdown batches.
-- Numbered 016 because 015_public_rate_limits.sql already landed on this branch.

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS margin_floor_cents integer NOT NULL DEFAULT 800;

ALTER TABLE public.store_settings DROP CONSTRAINT IF EXISTS store_settings_margin_floor_nonneg;
ALTER TABLE public.store_settings
  ADD CONSTRAINT store_settings_margin_floor_nonneg CHECK (margin_floor_cents >= 0);

CREATE TABLE IF NOT EXISTS public.pricing_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL,
  current_price_cents integer NOT NULL CHECK (current_price_cents >= 0),
  suggested_cents integer NOT NULL CHECK (suggested_cents >= 0),
  override_cents integer CHECK (override_cents IS NULL OR override_cents >= 0),
  margin_floor_cents integer NOT NULL CHECK (margin_floor_cents >= 0),
  buyback_cost_cents integer NOT NULL DEFAULT 0 CHECK (buyback_cost_cents >= 0),
  comp_median_cents integer CHECK (comp_median_cents IS NULL OR comp_median_cents >= 0),
  copies_on_hand integer NOT NULL DEFAULT 0 CHECK (copies_on_hand >= 0),
  flag text NOT NULL CHECK (flag IN ('BASELINE', 'OVERSTOCK', 'UNDERPRICED_GEM', 'FLOOR')),
  rationale text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'OVERRIDDEN', 'DISMISSED')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, catalog_item_id) REFERENCES public.catalog_items (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.reorder_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL,
  min_par_qty integer NOT NULL DEFAULT 1 CHECK (min_par_qty >= 0),
  target_par_qty integer NOT NULL DEFAULT 2 CHECK (target_par_qty >= 0),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, catalog_item_id),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, catalog_item_id) REFERENCES public.catalog_items (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.reorder_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL,
  rule_id uuid,
  isbn_13 text,
  title text NOT NULL,
  vendor_name text NOT NULL DEFAULT 'Ingram Content Group',
  est_unit_cost_cents integer CHECK (est_unit_cost_cents IS NULL OR est_unit_cost_cents >= 0),
  on_hand_qty integer NOT NULL DEFAULT 0,
  open_holds_qty integer NOT NULL DEFAULT 0,
  sold_30d numeric(10, 2) NOT NULL DEFAULT 0,
  reorder_score numeric(10, 2) NOT NULL DEFAULT 0,
  min_par_qty integer NOT NULL DEFAULT 1,
  target_par_qty integer NOT NULL DEFAULT 2,
  suggested_order_qty integer NOT NULL CHECK (suggested_order_qty >= 1),
  rationale text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ORDERED', 'DISMISSED')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, catalog_item_id) REFERENCES public.catalog_items (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.markdown_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  aging_days integer NOT NULL CHECK (aging_days IN (90, 180, 365)),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPLIED', 'REVERTED')),
  item_count integer NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  preview jsonb NOT NULL DEFAULT '{}'::jsonb,
  shelf_tags_html text,
  created_by text,
  applied_by text,
  reverted_by text,
  applied_at timestamptz,
  reverted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id)
);

CREATE INDEX IF NOT EXISTS pricing_recommendations_store_status_idx
  ON public.pricing_recommendations (store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS reorder_rules_store_status_idx
  ON public.reorder_rules (store_id, status, catalog_item_id);
CREATE INDEX IF NOT EXISTS reorder_suggestions_store_status_idx
  ON public.reorder_suggestions (store_id, status, reorder_score DESC);
CREATE INDEX IF NOT EXISTS markdown_batches_store_status_idx
  ON public.markdown_batches (store_id, status, aging_days);

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'pricing_recommendations', 'reorder_rules', 'reorder_suggestions', 'markdown_batches'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_read', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_write', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO cypressbound_app, authenticated
         USING (
           store_id = app_private.current_store_id()
           AND (
             app_private.current_sub() IS NULL
             OR app_private.is_store_member(store_id)
           )
         )',
      tenant_table || '_read',
      tenant_table
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO cypressbound_app, authenticated
         USING (
           store_id = app_private.current_store_id()
           AND app_private.has_store_role(store_id, ARRAY[''OWNER'', ''CO_OWNER_MANAGER'', ''CLERK'', ''STAFF''])
         )
         WITH CHECK (
           store_id = app_private.current_store_id()
           AND app_private.has_store_role(store_id, ARRAY[''OWNER'', ''CO_OWNER_MANAGER'', ''CLERK'', ''STAFF''])
         )',
      tenant_table || '_write',
      tenant_table
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO cypressbound_app, authenticated', tenant_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tenant_table);
  END LOOP;
END $$;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
