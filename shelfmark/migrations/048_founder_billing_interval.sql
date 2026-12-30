-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Founder checkout stores the billing interval and keeps plan_tier compatible with FOUNDER.

ALTER TABLE public.store_subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval text;

ALTER TABLE public.store_subscriptions
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;

ALTER TABLE public.store_subscriptions
  DROP CONSTRAINT IF EXISTS store_subscriptions_plan_tier_check;

ALTER TABLE public.store_subscriptions
  ADD CONSTRAINT store_subscriptions_plan_tier_check
  CHECK (plan_tier IN ('FOUNDER', 'STANDARD', 'PRO', 'PAUSED', 'TRIAL'));

ALTER TABLE public.store_subscriptions
  DROP CONSTRAINT IF EXISTS store_subscriptions_billing_interval_check;

ALTER TABLE public.store_subscriptions
  ADD CONSTRAINT store_subscriptions_billing_interval_check
  CHECK (billing_interval IS NULL OR billing_interval IN ('MONTHLY', 'ANNUAL'));
