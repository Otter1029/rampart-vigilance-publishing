-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 11: payment-agnostic checkout, gift cards, and accounting exports.

CREATE TABLE IF NOT EXISTS public.store_payment_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('SQUARE', 'STRIPE_CONNECT', 'EXTERNAL_TERMINAL')),
  is_default boolean NOT NULL DEFAULT false,
  is_enabled boolean NOT NULL DEFAULT true,
  mode text NOT NULL DEFAULT 'SANDBOX' CHECK (mode IN ('SANDBOX', 'LIVE')),
  connected_account_id text,
  terminal_location_id text,
  platform_fee_bps integer NOT NULL DEFAULT 0 CHECK (platform_fee_bps BETWEEN 0 AND 500),
  platform_fee_fixed_cts integer NOT NULL DEFAULT 0 CHECK (platform_fee_fixed_cts BETWEEN 0 AND 500),
  encrypted_config text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, provider)
);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_ref text NOT NULL,
  idempotency_key text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('SQUARE', 'STRIPE_CONNECT', 'EXTERNAL_TERMINAL', 'CASH', 'GIFT_CARD', 'STORE_CREDIT')),
  provider_payment_id text,
  external_auth_code text CHECK (external_auth_code IS NULL OR char_length(external_auth_code) <= 64),
  subtotal_cents integer NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents integer NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents integer NOT NULL CHECK (total_cents >= 0),
  platform_fee_cents integer NOT NULL DEFAULT 0 CHECK (platform_fee_cents >= 0),
  refunded_cents integer NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0 AND refunded_cents <= total_cents),
  status text NOT NULL CHECK (status IN ('PENDING', 'AUTHORIZED', 'CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED', 'VOIDED')),
  settled_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.gift_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  card_type text NOT NULL CHECK (card_type IN ('PHYSICAL', 'DIGITAL')),
  code_hash text NOT NULL,
  code_last4 text NOT NULL CHECK (code_last4 ~ '^[0-9A-Z]{4}$'),
  initial_balance_cents integer NOT NULL CHECK (initial_balance_cents > 0 AND initial_balance_cents <= 100000),
  current_balance_cents integer NOT NULL CHECK (current_balance_cents >= 0),
  recipient_name text CHECK (recipient_name IS NULL OR char_length(recipient_name) <= 120),
  recipient_email text CHECK (recipient_email IS NULL OR char_length(recipient_email) <= 160),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DEPLETED', 'SUSPENDED', 'VOIDED')),
  issued_by text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, code_hash)
);

CREATE TABLE IF NOT EXISTS public.gift_card_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  gift_card_id uuid NOT NULL REFERENCES public.gift_cards(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('ISSUE', 'RELOAD', 'REDEEM', 'REFUND_RESTORE', 'VOID')),
  delta_cents integer NOT NULL CHECK (delta_cents <> 0),
  balance_after_cents integer NOT NULL CHECK (balance_after_cents >= 0),
  payment_tx_id uuid REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  actor_sub text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.accounting_account_maps (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  target_system text NOT NULL DEFAULT 'QBO' CHECK (target_system IN ('QBO', 'XERO')),
  sales_revenue_acct text NOT NULL DEFAULT '4000 Book & Retail Sales',
  sales_tax_payable_acct text NOT NULL DEFAULT '2100 Sales Tax Payable',
  buyback_cogs_acct text NOT NULL DEFAULT '5100 Used Book Buyback COGS',
  store_credit_liability_acct text NOT NULL DEFAULT '2200 Store Credit Liability',
  gift_card_liability_acct text NOT NULL DEFAULT '2210 Gift Card Deferred Liability',
  clearing_square_acct text NOT NULL DEFAULT '1050 Square Clearing',
  clearing_stripe_acct text NOT NULL DEFAULT '1055 Stripe Clearing',
  clearing_external_acct text NOT NULL DEFAULT '1060 External Terminal Clearing',
  clearing_cash_acct text NOT NULL DEFAULT '1010 Cash Drawer',
  processor_fee_expense_acct text NOT NULL DEFAULT '6150 Payment Processing Fees',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.accounting_export_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  target_system text NOT NULL CHECK (target_system IN ('QBO', 'XERO')),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  journal_line_count integer NOT NULL CHECK (journal_line_count >= 0),
  total_debits_cents integer NOT NULL CHECK (total_debits_cents >= 0),
  total_credits_cents integer NOT NULL CHECK (total_credits_cents = total_debits_cents),
  generated_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_store_created ON public.payment_transactions (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_cards_store_status ON public.gift_cards (store_id, status, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_card_ledger_card ON public.gift_card_ledger (store_id, gift_card_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acct_exports_store ON public.accounting_export_runs (store_id, created_at DESC);

CREATE OR REPLACE FUNCTION app_private.reject_gift_card_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'gift_card_ledger is append-only';
END;
$$;

DROP TRIGGER IF EXISTS gift_card_ledger_immutable ON public.gift_card_ledger;
CREATE TRIGGER gift_card_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.gift_card_ledger
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_gift_card_ledger_mutation();

CREATE OR REPLACE FUNCTION app_private.gift_card_public_balance(p_store_id uuid, p_code_hash text)
RETURNS TABLE (
  status text,
  code_last4 text,
  current_balance_cents integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT g.status, g.code_last4, g.current_balance_cents
    FROM public.gift_cards g
   WHERE g.store_id = p_store_id
     AND g.code_hash = p_code_hash
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION app_private.gift_card_public_balance(uuid, text) TO cypressbound_app, authenticated;

ALTER TABLE public.store_payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_payment_providers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gift_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_cards FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gift_card_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_card_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_account_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_account_maps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_export_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_export_runs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_payment_providers_read ON public.store_payment_providers;
CREATE POLICY store_payment_providers_read ON public.store_payment_providers
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS store_payment_providers_write ON public.store_payment_providers;
CREATE POLICY store_payment_providers_write ON public.store_payment_providers
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS payment_transactions_read ON public.payment_transactions;
CREATE POLICY payment_transactions_read ON public.payment_transactions
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS payment_transactions_write ON public.payment_transactions;
CREATE POLICY payment_transactions_write ON public.payment_transactions
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS gift_cards_read ON public.gift_cards;
CREATE POLICY gift_cards_read ON public.gift_cards
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS gift_cards_write ON public.gift_cards;
CREATE POLICY gift_cards_write ON public.gift_cards
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS gift_card_ledger_read ON public.gift_card_ledger;
CREATE POLICY gift_card_ledger_read ON public.gift_card_ledger
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS gift_card_ledger_insert ON public.gift_card_ledger;
CREATE POLICY gift_card_ledger_insert ON public.gift_card_ledger
  FOR INSERT TO cypressbound_app, authenticated
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS accounting_account_maps_read ON public.accounting_account_maps;
CREATE POLICY accounting_account_maps_read ON public.accounting_account_maps
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS accounting_account_maps_write ON public.accounting_account_maps;
CREATE POLICY accounting_account_maps_write ON public.accounting_account_maps
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS accounting_export_runs_read ON public.accounting_export_runs;
CREATE POLICY accounting_export_runs_read ON public.accounting_export_runs
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS accounting_export_runs_insert ON public.accounting_export_runs;
CREATE POLICY accounting_export_runs_insert ON public.accounting_export_runs
  FOR INSERT TO cypressbound_app, authenticated
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_payment_providers TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_transactions TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gift_cards TO cypressbound_app, authenticated;
GRANT SELECT, INSERT ON public.gift_card_ledger TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounting_account_maps TO cypressbound_app, authenticated;
GRANT SELECT, INSERT ON public.accounting_export_runs TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_payment_providers FROM anon;
REVOKE ALL ON public.payment_transactions FROM anon;
REVOKE ALL ON public.gift_cards FROM anon;
REVOKE ALL ON public.gift_card_ledger FROM anon;
REVOKE ALL ON public.accounting_account_maps FROM anon;
REVOKE ALL ON public.accounting_export_runs FROM anon;

INSERT INTO public.store_payment_providers (
  store_id, provider, is_default, is_enabled, mode, platform_fee_bps, platform_fee_fixed_cts
)
SELECT s.id, 'SQUARE', true, true, 'SANDBOX', 0, 0
  FROM public.stores s
 WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id, provider) DO NOTHING;

INSERT INTO public.store_payment_providers (
  store_id, provider, is_default, is_enabled, mode, platform_fee_bps, platform_fee_fixed_cts
)
SELECT s.id, provider, false, true, 'SANDBOX', 0, 0
  FROM public.stores s
  CROSS JOIN (VALUES ('STRIPE_CONNECT'), ('EXTERNAL_TERMINAL')) AS p(provider)
 WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id, provider) DO NOTHING;

INSERT INTO public.accounting_account_maps (store_id)
SELECT s.id FROM public.stores s WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id) DO NOTHING;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
