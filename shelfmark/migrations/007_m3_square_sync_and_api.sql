-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 3: floor scan idempotency, Square sync wizard, reconciliation, and mobile API tokens.

UPDATE public.stores
   SET public_email = 'info@theprintedpage-ingram.com',
       address = '610 Highway 39, Unit B, Ingram, TX 78025',
       public_phone = COALESCE(public_phone, '(830) 367-7853'),
       website_url = COALESCE(website_url, 'https://www.theprintedpage-ingram.com/'),
       coffee_bar_live = false
 WHERE slug = 'the-printed-page-ingram';

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS tax_config_json jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS used_book_square_mode text NOT NULL DEFAULT 'sticker_tier_items';

ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS onboarding_state jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS square_sync_mode text NOT NULL DEFAULT 'CSV_FIRST';
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS nudges_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.store_settings ADD COLUMN IF NOT EXISTS square_sync_environment text NOT NULL DEFAULT 'SANDBOX';

ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS list_price_source text;

CREATE TABLE IF NOT EXISTS public.floor_scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  raw_barcode text NOT NULL,
  normalized_isbn13 text,
  code_type text NOT NULL,
  qty_delta integer NOT NULL DEFAULT 1 CHECK (qty_delta >= 1),
  shelf_code text,
  source text NOT NULL,
  scanned_by text,
  scanned_at timestamptz NOT NULL DEFAULT now(),
  sync_status text NOT NULL,
  review_reason text,
  catalog_item_id uuid,
  qty_on_hand integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.square_tax_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  tax_category text NOT NULL CHECK (tax_category IN ('book_tax', 'food_beverage_tax', 'exempt')),
  square_tax_id text,
  square_tax_name text,
  rate_bps integer CHECK (rate_bps IS NULL OR rate_bps BETWEEN 0 AND 2000),
  mapped_by text NOT NULL,
  mapped_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, environment, tax_category),
  UNIQUE (store_id, id),
  CHECK (tax_category = 'exempt' OR square_tax_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.square_dry_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  dry_run_hash text NOT NULL,
  preview_json jsonb NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes'
);

CREATE TABLE IF NOT EXISTS public.square_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  run_kind text NOT NULL DEFAULT 'CATALOG_INITIAL'
    CHECK (run_kind IN ('CATALOG_INITIAL', 'CATALOG_UPDATE', 'INVENTORY_INITIAL', 'RECONCILE_PUSH')),
  initiated_by text NOT NULL,
  dry_run_hash text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'CANCELLED')),
  created_count integer NOT NULL DEFAULT 0,
  updated_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  idempotency_key text NOT NULL,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (store_id, idempotency_key),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.square_reconciliation_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  catalog_item_id uuid,
  square_location_id text,
  square_variation_id text,
  cypressbound_qty integer,
  square_qty integer,
  delta integer GENERATED ALWAYS AS (COALESCE(square_qty, 0) - COALESCE(cypressbound_qty, 0)) STORED,
  reason text NOT NULL CHECK (reason IN ('COUNT_DRIFT', 'UNMAPPED_LOCATION', 'UNMAPPED_VARIATION', 'DELIST_REQUIRED', 'WEBHOOK_CONFLICT')),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED_ACCEPT_SQUARE', 'RESOLVED_PUSH_CYPRESSBOUND', 'DISMISSED')),
  online_channel text,
  online_sku text,
  online_listing_ref text,
  webhook_event_id text,
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_by text,
  resolved_at timestamptz,
  resolution_note text,
  UNIQUE (store_id, id),
  CHECK (store_id IS NOT NULL OR reason = 'UNMAPPED_LOCATION')
);

CREATE UNIQUE INDEX IF NOT EXISTS square_recon_open_uidx
  ON public.square_reconciliation_queue (
    COALESCE(store_id, '00000000-0000-0000-0000-000000000000'::uuid),
    reason,
    COALESCE(square_variation_id, ''),
    COALESCE(catalog_item_id::text, ''),
    COALESCE(online_channel, '')
  )
  WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS public.auth_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_sub text NOT NULL,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  parent_id uuid REFERENCES public.auth_refresh_tokens(id),
  device_id text,
  platform text CHECK (platform IS NULL OR platform IN ('ios', 'android', 'web')),
  app_version text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IS NULL OR revoke_reason IN ('ROTATED', 'LOGOUT', 'REUSE_DETECTED', 'ADMIN', 'EXPIRED'))
);
CREATE INDEX IF NOT EXISTS auth_refresh_tokens_family_idx ON public.auth_refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS public.api_idempotency_keys (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  idempotency_key uuid NOT NULL,
  request_hash text NOT NULL,
  state text NOT NULL DEFAULT 'IN_PROGRESS' CHECK (state IN ('IN_PROGRESS', 'COMPLETED')),
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  PRIMARY KEY (store_id, actor_id, method, path, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.user_onboarding_state (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_sub text NOT NULL,
  checklist_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  dismissed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, user_sub)
);

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_sub text NOT NULL,
  store_id uuid REFERENCES public.stores(id),
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'BLOCKED_SOLE_OWNER', 'COMPLETED')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_runtime_secrets (
  name text PRIMARY KEY,
  secret_value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.floor_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_tax_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_dry_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_reconciliation_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_onboarding_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_runtime_secrets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.floor_scan_events, public.square_tax_mappings, public.square_dry_runs,
  public.square_sync_runs, public.square_reconciliation_queue, public.auth_refresh_tokens,
  public.api_idempotency_keys, public.user_onboarding_state, public.account_deletion_requests,
  public.app_runtime_secrets FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.floor_scan_events, public.square_tax_mappings,
  public.square_dry_runs, public.square_sync_runs, public.api_idempotency_keys,
  public.user_onboarding_state TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.square_reconciliation_queue, public.account_deletion_requests
  TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.floor_scan_events, public.square_tax_mappings,
  public.square_dry_runs, public.square_sync_runs, public.api_idempotency_keys,
  public.user_onboarding_state, public.auth_refresh_tokens, public.app_runtime_secrets TO service_role;

DROP POLICY IF EXISTS floor_scan_events_tenant ON public.floor_scan_events;
CREATE POLICY floor_scan_events_tenant ON public.floor_scan_events FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS square_tax_mappings_tenant ON public.square_tax_mappings;
CREATE POLICY square_tax_mappings_tenant ON public.square_tax_mappings FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS square_dry_runs_tenant ON public.square_dry_runs;
CREATE POLICY square_dry_runs_tenant ON public.square_dry_runs FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS square_sync_runs_tenant ON public.square_sync_runs;
CREATE POLICY square_sync_runs_tenant ON public.square_sync_runs FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS api_idempotency_keys_tenant ON public.api_idempotency_keys;
CREATE POLICY api_idempotency_keys_tenant ON public.api_idempotency_keys FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS user_onboarding_state_tenant ON public.user_onboarding_state;
CREATE POLICY user_onboarding_state_tenant ON public.user_onboarding_state FOR ALL TO authenticated
  USING (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid)
  WITH CHECK (store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid);

DROP POLICY IF EXISTS square_reconciliation_queue_tenant ON public.square_reconciliation_queue;
CREATE POLICY square_reconciliation_queue_tenant ON public.square_reconciliation_queue FOR ALL TO authenticated
  USING (
    store_id IS NOT NULL
    AND store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid
  )
  WITH CHECK (
    store_id IS NOT NULL
    AND store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid
  );
DROP POLICY IF EXISTS square_reconciliation_queue_service ON public.square_reconciliation_queue;
CREATE POLICY square_reconciliation_queue_service ON public.square_reconciliation_queue FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS account_deletion_requests_tenant ON public.account_deletion_requests;
CREATE POLICY account_deletion_requests_tenant ON public.account_deletion_requests FOR ALL TO authenticated
  USING (
    store_id IS NOT NULL
    AND store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid
  )
  WITH CHECK (
    store_id IS NOT NULL
    AND store_id = NULLIF(current_setting('app.current_store_id', true), '')::uuid
  );
DROP POLICY IF EXISTS account_deletion_requests_service ON public.account_deletion_requests;
CREATE POLICY account_deletion_requests_service ON public.account_deletion_requests FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS auth_refresh_tokens_service ON public.auth_refresh_tokens;
CREATE POLICY auth_refresh_tokens_service ON public.auth_refresh_tokens FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS app_runtime_secrets_service ON public.app_runtime_secrets;
CREATE POLICY app_runtime_secrets_service ON public.app_runtime_secrets FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
