-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Additive AI pricing usage cap and advice source labels.
-- Reverse:
--   DROP TABLE IF EXISTS public.pricing_ai_usage;
--   ALTER TABLE public.store_settings DROP COLUMN IF EXISTS ai_pricing_daily_cap;
--   ALTER TABLE public.pricing_recommendations DROP COLUMN IF EXISTS advice_source;

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS ai_pricing_daily_cap integer NOT NULL DEFAULT 40;

ALTER TABLE public.store_settings DROP CONSTRAINT IF EXISTS store_settings_ai_pricing_daily_cap_nonneg;
ALTER TABLE public.store_settings
  ADD CONSTRAINT store_settings_ai_pricing_daily_cap_nonneg CHECK (ai_pricing_daily_cap >= 0);

ALTER TABLE public.pricing_recommendations
  ADD COLUMN IF NOT EXISTS advice_source text NOT NULL DEFAULT 'rule-based';

CREATE TABLE IF NOT EXISTS public.pricing_ai_usage (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  usage_date date NOT NULL DEFAULT CURRENT_DATE,
  call_count integer NOT NULL DEFAULT 0 CHECK (call_count >= 0),
  PRIMARY KEY (store_id, usage_date)
);

ALTER TABLE public.pricing_ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_ai_usage FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pricing_ai_usage_tenant ON public.pricing_ai_usage;
CREATE POLICY pricing_ai_usage_tenant ON public.pricing_ai_usage
  FOR ALL TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id())
  WITH CHECK (store_id = app_private.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pricing_ai_usage TO cypressbound_app, authenticated;
REVOKE ALL ON public.pricing_ai_usage FROM anon;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
