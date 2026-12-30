-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 4: customer portal, pricing comps, and forced tenant RLS.

DO $$
BEGIN
  CREATE ROLE cypressbound_app NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.customer_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id uuid,
  email_normalized text NOT NULL,
  password_hash text,
  display_name text,
  avatar_key text,
  avatar_content_type text,
  reading_genres jsonb NOT NULL DEFAULT '[]'::jsonb,
  format_prefs jsonb NOT NULL DEFAULT '[]'::jsonb,
  newsletter_opt_in boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, email_normalized),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.customer_magic_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, account_id) REFERENCES public.customer_accounts (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.customer_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  sid uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, account_id) REFERENCES public.customer_accounts (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.customer_email_consent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  account_id uuid,
  email_normalized text NOT NULL,
  action text NOT NULL CHECK (action IN ('OPT_IN', 'OPT_OUT')),
  source text NOT NULL,
  ip_hash text,
  unsubscribe_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.reject_consent_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'customer_email_consent_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS customer_email_consent_events_immutable ON public.customer_email_consent_events;
CREATE TRIGGER customer_email_consent_events_immutable
  BEFORE UPDATE OR DELETE ON public.customer_email_consent_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_consent_mutation();

CREATE TABLE IF NOT EXISTS public.isbn_market_comps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  isbn13 text NOT NULL,
  source text NOT NULL,
  price_cents integer,
  url text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (store_id, isbn13, source)
);

CREATE TABLE IF NOT EXISTS public.trade_in_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  buyback_line_id uuid,
  isbn13 text,
  title text,
  comp_source text,
  comp_price_cents integer,
  comp_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trade_in_items ADD COLUMN IF NOT EXISTS comp_source text;
ALTER TABLE public.trade_in_items ADD COLUMN IF NOT EXISTS comp_price_cents integer;
ALTER TABLE public.trade_in_items ADD COLUMN IF NOT EXISTS comp_checked_at timestamptz;

CREATE OR REPLACE FUNCTION app_private.current_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_store_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.current_user_sub()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_user_sub', true), '')
$$;

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'store_memberships','store_settings','store_counters','vendors','catalog_items','customer_wishlists',
    'buyback_transactions','buyback_lines','purchase_orders','purchase_order_lines','receiving_events',
    'vendor_returns','inventory_ledger','sync_log','scan_events','store_public_keys','loyalty_tiers',
    'customers','fundraiser_campaigns','fundraiser_milestones','loyalty_ledger','fundraiser_contributions',
    'store_credit_ledger','inquiries','inquiry_messages','chat_turns','floor_scan_events','square_tax_mappings',
    'square_dry_runs','square_sync_runs','api_idempotency_keys','user_onboarding_state','customer_accounts',
    'customer_magic_links','customer_refresh_tokens','customer_email_consent_events','isbn_market_comps','trade_in_items'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_tenant', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO cypressbound_app, authenticated
         USING (store_id = app_private.current_store_id())
         WITH CHECK (store_id = app_private.current_store_id())',
      tenant_table || '_tenant',
      tenant_table
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO cypressbound_app, authenticated', tenant_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tenant_table);
  END LOOP;
END $$;

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stores FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stores_tenant ON public.stores;
CREATE POLICY stores_tenant ON public.stores FOR ALL TO cypressbound_app, authenticated
  USING (
    id = app_private.current_store_id()
    OR EXISTS (
      SELECT 1 FROM public.store_memberships m
      WHERE m.store_id = stores.id AND m.user_sub = app_private.current_user_sub()
    )
  )
  WITH CHECK (id = app_private.current_store_id() OR app_private.current_user_sub() IS NOT NULL);
GRANT SELECT, INSERT, UPDATE ON public.stores TO cypressbound_app, authenticated;

ALTER TABLE public.square_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_webhook_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS square_webhook_events_tenant ON public.square_webhook_events;
CREATE POLICY square_webhook_events_tenant ON public.square_webhook_events FOR ALL TO cypressbound_app, authenticated
  USING (store_id IS NULL OR store_id = app_private.current_store_id())
  WITH CHECK (store_id IS NULL OR store_id = app_private.current_store_id());

ALTER TABLE public.square_reconciliation_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.square_reconciliation_queue FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS square_reconciliation_queue_tenant ON public.square_reconciliation_queue;
CREATE POLICY square_reconciliation_queue_tenant ON public.square_reconciliation_queue FOR ALL TO cypressbound_app, authenticated
  USING (store_id IS NOT NULL AND store_id = app_private.current_store_id())
  WITH CHECK (store_id IS NOT NULL AND store_id = app_private.current_store_id());
DROP POLICY IF EXISTS square_reconciliation_queue_service ON public.square_reconciliation_queue;
CREATE POLICY square_reconciliation_queue_service ON public.square_reconciliation_queue FOR ALL TO service_role
  USING (true) WITH CHECK (true);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_deletion_requests_tenant ON public.account_deletion_requests;
CREATE POLICY account_deletion_requests_tenant ON public.account_deletion_requests FOR ALL TO cypressbound_app, authenticated
  USING (store_id IS NOT NULL AND store_id = app_private.current_store_id())
  WITH CHECK (store_id IS NOT NULL AND store_id = app_private.current_store_id());

ALTER TABLE public.auth_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_refresh_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS auth_refresh_tokens_subject ON public.auth_refresh_tokens;
CREATE POLICY auth_refresh_tokens_subject ON public.auth_refresh_tokens FOR ALL TO cypressbound_app, authenticated
  USING (user_sub = app_private.current_user_sub())
  WITH CHECK (user_sub = app_private.current_user_sub());
DROP POLICY IF EXISTS auth_refresh_tokens_service ON public.auth_refresh_tokens;
CREATE POLICY auth_refresh_tokens_service ON public.auth_refresh_tokens FOR ALL TO service_role
  USING (true) WITH CHECK (true);

ALTER TABLE public.app_runtime_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_runtime_secrets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_secrets_service ON public.app_runtime_secrets;
CREATE POLICY app_runtime_secrets_service ON public.app_runtime_secrets FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS store_memberships_self ON public.store_memberships;
CREATE POLICY store_memberships_self ON public.store_memberships FOR SELECT TO cypressbound_app, authenticated
  USING (user_sub = app_private.current_user_sub() OR store_id = app_private.current_store_id());

GRANT USAGE ON SCHEMA app_private TO cypressbound_app;
GRANT EXECUTE ON FUNCTION app_private.current_store_id() TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.current_user_sub() TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.square_webhook_events, public.square_reconciliation_queue,
  public.account_deletion_requests, public.auth_refresh_tokens TO cypressbound_app, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cypressbound_app, authenticated;
GRANT SELECT ON public.store_credit_balances, public.loyalty_points_balances, public.fundraiser_campaign_progress,
  public.widget_catalog_public, public.widget_store_profile_public TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_fundraiser_milestones(uuid, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_fundraiser_perk(uuid, uuid) TO cypressbound_app, authenticated;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
