-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 9: commercial multi-tenant onboarding, plan entitlements, and sandbox billing.

CREATE TABLE IF NOT EXISTS public.store_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL UNIQUE REFERENCES public.stores(id) ON DELETE CASCADE,
  plan_tier text NOT NULL CHECK (plan_tier IN ('TRIAL', 'STANDARD', 'PRO', 'PAUSED')),
  seat_limit integer NOT NULL CHECK (seat_limit >= 1),
  white_label_enabled boolean NOT NULL DEFAULT false,
  custom_domain_enabled boolean NOT NULL DEFAULT false,
  billing_status text NOT NULL DEFAULT 'TRIALING',
  stripe_customer_id text,
  stripe_subscription_id text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.store_onboarding_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  step_key text NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  completed_by text,
  completed_at timestamptz,
  UNIQUE (store_id, step_key)
);

CREATE TABLE IF NOT EXISTS public.billing_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id text NOT NULL UNIQUE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  status text NOT NULL CHECK (status IN ('PROCESSED', 'IGNORED', 'FAILED')),
  payload_summary text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  stripe_invoice_id text NOT NULL UNIQUE,
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  currency text NOT NULL DEFAULT 'usd',
  status text NOT NULL,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.store_buyback_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  category text NOT NULL,
  grade text NOT NULL CHECK (grade IN ('LN', 'VG', 'G')),
  list_band_cents integer NOT NULL CHECK (list_band_cents > 0),
  shelf_cents integer NOT NULL CHECK (shelf_cents >= 0),
  sticker_label text NOT NULL,
  credit_rate_bps integer NOT NULL CHECK (credit_rate_bps >= 0),
  credit_cents integer NOT NULL CHECK (credit_cents >= 0),
  cash_eligible boolean NOT NULL DEFAULT false,
  cash_rate_bps integer NOT NULL DEFAULT 0 CHECK (cash_rate_bps >= 0),
  cash_cents integer NOT NULL DEFAULT 0 CHECK (cash_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, category, grade, list_band_cents)
);

CREATE INDEX IF NOT EXISTS store_onboarding_steps_store_idx
  ON public.store_onboarding_steps (store_id, step_key);
CREATE INDEX IF NOT EXISTS billing_webhook_events_store_idx
  ON public.billing_webhook_events (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS subscription_invoices_store_idx
  ON public.subscription_invoices (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS store_buyback_rules_store_idx
  ON public.store_buyback_rules (store_id, category, grade);

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'store_subscriptions', 'store_onboarding_steps', 'billing_webhook_events', 'subscription_invoices', 'store_buyback_rules'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_read', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_write', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO cypressbound_app, authenticated
         USING (
           store_id IS NOT NULL
           AND store_id = app_private.current_store_id()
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
           store_id IS NOT NULL
           AND store_id = app_private.current_store_id()
           AND app_private.has_store_role(store_id, ARRAY[''OWNER'', ''CO_OWNER_MANAGER''])
         )
         WITH CHECK (
           store_id IS NOT NULL
           AND store_id = app_private.current_store_id()
           AND app_private.has_store_role(store_id, ARRAY[''OWNER'', ''CO_OWNER_MANAGER''])
         )',
      tenant_table || '_write',
      tenant_table
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO cypressbound_app, authenticated', tenant_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tenant_table);
  END LOOP;
END $$;

DROP POLICY IF EXISTS billing_webhook_events_ingest ON public.billing_webhook_events;
CREATE POLICY billing_webhook_events_ingest ON public.billing_webhook_events
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  )
  WITH CHECK (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  );

DROP POLICY IF EXISTS subscription_invoices_ingest ON public.subscription_invoices;
CREATE POLICY subscription_invoices_ingest ON public.subscription_invoices
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  )
  WITH CHECK (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  );

DROP POLICY IF EXISTS store_subscriptions_ingest ON public.store_subscriptions;
CREATE POLICY store_subscriptions_ingest ON public.store_subscriptions
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  )
  WITH CHECK (
    app_private.current_store_id() IS NULL
    AND app_private.current_sub() IS NULL
  );

INSERT INTO public.store_subscriptions (
  store_id, plan_tier, seat_limit, white_label_enabled, custom_domain_enabled,
  billing_status, trial_ends_at, current_period_end
)
SELECT
  s.id, 'PRO', 25, true, true, 'ACTIVE', NULL, NULL
FROM public.stores s
WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id) DO UPDATE
  SET plan_tier = 'PRO',
      seat_limit = 25,
      white_label_enabled = true,
      custom_domain_enabled = true,
      billing_status = 'ACTIVE',
      updated_at = now();

INSERT INTO public.store_onboarding_steps (store_id, step_key, completed, completed_by, completed_at)
SELECT s.id, step.step_key, true, 'flagship-seed', now()
FROM public.stores s
CROSS JOIN (
  VALUES
    ('store_profile'),
    ('brand_theme'),
    ('buyback_rules'),
    ('sample_catalog'),
    ('launch_checklist')
) AS step(step_key)
WHERE s.slug = 'the-printed-page-ingram'
ON CONFLICT (store_id, step_key) DO NOTHING;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
