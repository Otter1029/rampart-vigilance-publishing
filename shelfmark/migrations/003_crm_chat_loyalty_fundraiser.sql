-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 2: CRM, inquiries, loyalty, bucketed store credit, and fundraisers.
-- Builds on 001_init.sql and 002_online_price_and_images.sql.
-- gen_random_uuid() is built in; the pgcrypto extension is not required.

DO $$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.current_sub()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
    NULLIF(current_setting('app.current_user_sub', true), '')
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_store_member(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
    WHERE m.store_id = p_store_id
      AND m.user_sub = app_private.current_sub()
  );
$$;

CREATE OR REPLACE FUNCTION app_private.has_store_role(p_store_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_memberships m
    WHERE m.store_id = p_store_id
      AND m.user_sub = app_private.current_sub()
      AND m.role = ANY (p_roles)
  );
$$;

REVOKE ALL ON FUNCTION app_private.current_sub() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.is_store_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.has_store_role(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.current_sub() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.is_store_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_store_role(uuid, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; post a reversing entry instead', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS coffee_bar_live boolean NOT NULL DEFAULT false;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS public_phone text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS public_email text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS website_url text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS hours_text text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS holiday_closures text;
ALTER TABLE public.inventory_ledger ALTER COLUMN source SET DEFAULT 'CYPRESSBOUND_UI';
UPDATE public.inventory_ledger SET source = 'CYPRESSBOUND_UI' WHERE source = 'APP_UI';

CREATE TABLE IF NOT EXISTS public.store_public_keys (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id        uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  key_prefix      text NOT NULL,
  key_hash        text NOT NULL,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz,
  UNIQUE (key_hash),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.loyalty_tiers (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  tier_code                   text NOT NULL CHECK (tier_code ~ '^[A-Z0-9_]+$'),
  tier_name                   text NOT NULL,
  rank                        integer NOT NULL CHECK (rank >= 1),
  min_annual_spend_cents      integer NOT NULL DEFAULT 0 CHECK (min_annual_spend_cents >= 0),
  min_points                  integer NOT NULL DEFAULT 0 CHECK (min_points >= 0),
  fundraiser_unlock_cents     integer CHECK (fundraiser_unlock_cents IS NULL OR fundraiser_unlock_cents >= 0),
  earn_multiplier_bps         integer NOT NULL DEFAULT 10000 CHECK (earn_multiplier_bps BETWEEN 0 AND 100000),
  perks_json                  jsonb NOT NULL DEFAULT '{}'::jsonb,
  bonus_credit_bps            integer NOT NULL DEFAULT 0 CHECK (bonus_credit_bps BETWEEN 0 AND 10000),
  early_access                boolean NOT NULL DEFAULT false,
  free_hold_days              integer NOT NULL DEFAULT 7 CHECK (free_hold_days >= 0),
  badge_code                  text,
  is_active                   boolean NOT NULL DEFAULT true,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, tier_code),
  UNIQUE (store_id, rank),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.customers (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  square_customer_id      text,
  display_name            text,
  email_normalized        text CHECK (email_normalized IS NULL OR email_normalized = lower(btrim(email_normalized))),
  phone_e164              text CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email_opt_in            boolean NOT NULL DEFAULT false,
  sms_opt_in              boolean NOT NULL DEFAULT false,
  marketing_opt_in        boolean NOT NULL DEFAULT false,
  loyalty_enrolled        boolean NOT NULL DEFAULT false,
  loyalty_enrolled_at     timestamptz,
  current_tier_id         uuid,
  tier_locked_until       date,
  lifetime_points         integer NOT NULL DEFAULT 0 CHECK (lifetime_points >= 0),
  points_balance          integer NOT NULL DEFAULT 0,
  qualifying_spend_cents  integer NOT NULL DEFAULT 0 CHECK (qualifying_spend_cents >= 0),
  badges                  text[] NOT NULL DEFAULT '{}',
  merged_into_customer_id uuid,
  square_synced_at        timestamptz,
  square_version          bigint,
  notes                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, current_tier_id) REFERENCES public.loyalty_tiers (store_id, id),
  FOREIGN KEY (store_id, merged_into_customer_id) REFERENCES public.customers (store_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_store_square_uidx
  ON public.customers (store_id, square_customer_id) WHERE square_customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_store_email_uidx
  ON public.customers (store_id, email_normalized) WHERE email_normalized IS NOT NULL AND merged_into_customer_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_store_phone_uidx
  ON public.customers (store_id, phone_e164) WHERE phone_e164 IS NOT NULL AND merged_into_customer_id IS NULL;
CREATE INDEX IF NOT EXISTS customers_store_tier_idx ON public.customers (store_id, current_tier_id);

CREATE TABLE IF NOT EXISTS public.fundraiser_campaigns (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                  uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  campaign_code             text NOT NULL,
  title                     text NOT NULL,
  platform                  text NOT NULL DEFAULT 'OTHER'
                              CHECK (platform IN ('INDIEGOGO','KICKSTARTER','IN_STORE_ONLY','OTHER')),
  external_url              text,
  goal_cents                integer NOT NULL CHECK (goal_cents > 0),
  online_pledges_cents      integer NOT NULL DEFAULT 0 CHECK (online_pledges_cents >= 0),
  round_up_enabled          boolean NOT NULL DEFAULT false,
  round_up_increment_cents  integer NOT NULL DEFAULT 100 CHECK (round_up_increment_cents IN (100, 500)),
  round_up_square_catalog_object_id text,
  status                    text NOT NULL DEFAULT 'DRAFT'
                              CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED','ARCHIVED')),
  starts_at                 timestamptz,
  ends_at                   timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, campaign_code),
  UNIQUE (store_id, id),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS fundraiser_one_active_per_store_uidx
  ON public.fundraiser_campaigns (store_id) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS public.fundraiser_milestones (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  fundraiser_campaign_id      uuid NOT NULL,
  milestone_code              text NOT NULL,
  title                       text NOT NULL,
  threshold_cents             integer NOT NULL CHECK (threshold_cents > 0),
  sort_order                  integer NOT NULL DEFAULT 0,
  unlocks_loyalty_tier_id     uuid,
  unlocks_badge_code          text,
  perks_json                  jsonb NOT NULL DEFAULT '{}'::jsonb,
  unlocked_at                 timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, fundraiser_campaign_id, milestone_code),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, fundraiser_campaign_id) REFERENCES public.fundraiser_campaigns (store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, unlocks_loyalty_tier_id) REFERENCES public.loyalty_tiers (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.loyalty_ledger (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id                 uuid NOT NULL,
  entry_type                  text NOT NULL CHECK (entry_type IN (
                                'SQUARE_SALE','ONLINE_ORDER','TRADE_IN','FUNDRAISER_UNLOCK',
                                'POINTS_REDEMPTION','REFUND_REVERSAL','TIER_CHANGE','MANUAL_ADJUSTMENT')),
  points_delta                integer NOT NULL DEFAULT 0,
  qualifying_spend_cents      integer NOT NULL DEFAULT 0,
  tier_after_id               uuid,
  square_payment_id           text,
  square_order_id             text,
  buyback_transaction_id      uuid,
  fundraiser_contribution_id  uuid,
  reverses_ledger_id          uuid,
  idempotency_key             text NOT NULL,
  reason                      text,
  actor_sub                   text,
  occurred_at                 timestamptz NOT NULL DEFAULT now(),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES public.customers (store_id, id),
  FOREIGN KEY (store_id, tier_after_id) REFERENCES public.loyalty_tiers (store_id, id),
  FOREIGN KEY (store_id, buyback_transaction_id) REFERENCES public.buyback_transactions (store_id, id),
  FOREIGN KEY (store_id, reverses_ledger_id) REFERENCES public.loyalty_ledger (store_id, id),
  CHECK (points_delta <> 0 OR qualifying_spend_cents <> 0 OR entry_type = 'TIER_CHANGE')
);
CREATE INDEX IF NOT EXISTS loyalty_ledger_customer_idx ON public.loyalty_ledger (store_id, customer_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS loyalty_ledger_square_payment_idx ON public.loyalty_ledger (store_id, square_payment_id) WHERE square_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.fundraiser_contributions (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  fundraiser_campaign_id      uuid NOT NULL,
  customer_id                 uuid,
  source                      text NOT NULL CHECK (source IN (
                                'PLATFORM_PLEDGE','IN_STORE_PRESALE','ROUND_UP',
                                'ONLINE_ORDER_DONATION','LOYALTY_ACTION','MANUAL','REFUND_REVERSAL')),
  amount_cents                integer NOT NULL CHECK (amount_cents <> 0),
  reward_tier_code            text,
  perk_coffee_credit_cents    integer NOT NULL DEFAULT 0 CHECK (perk_coffee_credit_cents >= 0),
  perk_fulfilled_at           timestamptz,
  perk_fulfilled_by           text,
  square_order_id             text,
  square_payment_id           text,
  external_pledge_ref         text,
  source_loyalty_ledger_id    uuid,
  reverses_contribution_id    uuid,
  idempotency_key             text NOT NULL,
  contributed_at              timestamptz NOT NULL DEFAULT now(),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, fundraiser_campaign_id) REFERENCES public.fundraiser_campaigns (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES public.customers (store_id, id),
  FOREIGN KEY (store_id, source_loyalty_ledger_id) REFERENCES public.loyalty_ledger (store_id, id),
  FOREIGN KEY (store_id, reverses_contribution_id) REFERENCES public.fundraiser_contributions (store_id, id),
  CHECK ((source = 'REFUND_REVERSAL') = (amount_cents < 0))
);
CREATE INDEX IF NOT EXISTS fundraiser_contributions_campaign_idx
  ON public.fundraiser_contributions (store_id, fundraiser_campaign_id, contributed_at);
CREATE INDEX IF NOT EXISTS fundraiser_contributions_customer_idx
  ON public.fundraiser_contributions (store_id, customer_id) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fundraiser_contributions_payment_roundup_uidx
  ON public.fundraiser_contributions (store_id, square_payment_id, source)
  WHERE square_payment_id IS NOT NULL AND source IN ('ROUND_UP','IN_STORE_PRESALE');

DO $$
BEGIN
  ALTER TABLE public.loyalty_ledger
    ADD CONSTRAINT loyalty_ledger_fundraiser_contribution_fk
    FOREIGN KEY (store_id, fundraiser_contribution_id)
    REFERENCES public.fundraiser_contributions (store_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.store_credit_ledger (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id                 uuid NOT NULL,
  credit_bucket               text NOT NULL CHECK (credit_bucket IN ('TRADE_IN','LOYALTY_REWARD','COFFEE_PERK')),
  entry_type                  text NOT NULL CHECK (entry_type IN (
                                'TRADE_IN_CREDIT','LOYALTY_REWARD','FUNDRAISER_PERK','REDEMPTION',
                                'EXPIRY','ADJUSTMENT','REVERSAL','OPENING_BALANCE')),
  amount_cents                integer NOT NULL CHECK (amount_cents <> 0),
  buyback_transaction_id      uuid,
  fundraiser_contribution_id  uuid,
  loyalty_ledger_id           uuid,
  square_order_id             text,
  square_payment_id           text,
  reverses_ledger_id          uuid,
  expires_at                  timestamptz,
  idempotency_key             text NOT NULL,
  note                        text,
  actor_sub                   text,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES public.customers (store_id, id),
  FOREIGN KEY (store_id, buyback_transaction_id) REFERENCES public.buyback_transactions (store_id, id),
  FOREIGN KEY (store_id, fundraiser_contribution_id) REFERENCES public.fundraiser_contributions (store_id, id),
  FOREIGN KEY (store_id, loyalty_ledger_id) REFERENCES public.loyalty_ledger (store_id, id),
  FOREIGN KEY (store_id, reverses_ledger_id) REFERENCES public.store_credit_ledger (store_id, id),
  CONSTRAINT store_credit_sign CHECK (
    (entry_type IN ('TRADE_IN_CREDIT','LOYALTY_REWARD','FUNDRAISER_PERK','OPENING_BALANCE') AND amount_cents > 0)
    OR (entry_type IN ('REDEMPTION','EXPIRY') AND amount_cents < 0)
    OR entry_type IN ('ADJUSTMENT','REVERSAL')
  ),
  CONSTRAINT store_credit_bucket_type CHECK (
    (entry_type <> 'TRADE_IN_CREDIT' OR credit_bucket = 'TRADE_IN')
    AND (entry_type <> 'FUNDRAISER_PERK' OR credit_bucket IN ('COFFEE_PERK','LOYALTY_REWARD'))
    AND (entry_type <> 'LOYALTY_REWARD' OR credit_bucket = 'LOYALTY_REWARD')
  )
);
CREATE INDEX IF NOT EXISTS store_credit_ledger_customer_idx
  ON public.store_credit_ledger (store_id, customer_id, credit_bucket, created_at DESC);
CREATE INDEX IF NOT EXISTS store_credit_ledger_buyback_idx
  ON public.store_credit_ledger (store_id, buyback_transaction_id) WHERE buyback_transaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inquiries (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id                uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  inquiry_number          text NOT NULL,
  channel                 text NOT NULL CHECK (channel IN ('WEB_FORM','CHATBOT','EMAIL','PHONE','IN_STORE')),
  category                text NOT NULL DEFAULT 'GENERAL' CHECK (category IN (
                            'GENERAL','STOCK_LOOKUP','SPECIAL_ORDER','USED_WISH_LIST','TRADE_IN',
                            'REFUND_EXCEPTION','BULK_ESTATE','AUTHOR_EVENT','FUNDRAISER','LOYALTY_CREDIT','OTHER')),
  status                  text NOT NULL DEFAULT 'NEW'
                            CHECK (status IN ('NEW','OPEN','WAITING_CUSTOMER','ESCALATED','RESOLVED','SPAM')),
  priority                text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  assigned_to_sub         text,
  customer_id             uuid,
  contact_name            text,
  contact_email_normalized text,
  contact_phone_e164      text CHECK (contact_phone_e164 IS NULL OR contact_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  preferred_contact       text CHECK (preferred_contact IS NULL OR preferred_contact IN ('CALL','TEXT','EMAIL')),
  subject                 text,
  wishlist_id             uuid,
  chat_session_id         text,
  idempotency_key         text,
  first_response_at       timestamptz,
  resolved_at             timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, inquiry_number),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES public.customers (store_id, id),
  FOREIGN KEY (store_id, wishlist_id) REFERENCES public.customer_wishlists (store_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS inquiries_store_idem_uidx
  ON public.inquiries (store_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS inquiries_inbox_idx ON public.inquiries (store_id, status, priority, created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_assignee_idx ON public.inquiries (store_id, assigned_to_sub) WHERE assigned_to_sub IS NOT NULL;
CREATE INDEX IF NOT EXISTS inquiries_wishlist_idx ON public.inquiries (store_id, wishlist_id) WHERE wishlist_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inquiry_messages (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id            uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  inquiry_id          uuid NOT NULL,
  sender_type         text NOT NULL CHECK (sender_type IN ('CUSTOMER','BOT','STAFF','SYSTEM')),
  sender_sub          text,
  visibility          text NOT NULL DEFAULT 'CUSTOMER' CHECK (visibility IN ('CUSTOMER','INTERNAL_NOTE')),
  body                text NOT NULL CHECK (length(body) BETWEEN 1 AND 8000),
  delivery_status     text NOT NULL DEFAULT 'LOGGED'
                        CHECK (delivery_status IN ('LOGGED','DRAFT_PENDING_APPROVAL','SENT','FAILED')),
  idempotency_key     text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, inquiry_id) REFERENCES public.inquiries (store_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS inquiry_messages_idem_uidx
  ON public.inquiry_messages (store_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS inquiry_messages_thread_idx ON public.inquiry_messages (store_id, inquiry_id, created_at);

DROP TRIGGER IF EXISTS loyalty_ledger_immutable ON public.loyalty_ledger;
CREATE TRIGGER loyalty_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_mutation();

DROP TRIGGER IF EXISTS store_credit_ledger_immutable ON public.store_credit_ledger;
CREATE TRIGGER store_credit_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.store_credit_ledger
  FOR EACH ROW EXECUTE FUNCTION app_private.reject_mutation();

CREATE OR REPLACE FUNCTION app_private.guard_fundraiser_contribution()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fundraiser_contributions is append-only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF current_setting('app.allow_perk_fulfillment', true) = 'on'
     AND NEW.store_id = OLD.store_id
     AND NEW.fundraiser_campaign_id = OLD.fundraiser_campaign_id
     AND NEW.amount_cents = OLD.amount_cents
     AND NEW.source = OLD.source
     AND NEW.idempotency_key = OLD.idempotency_key
     AND NEW.perk_coffee_credit_cents = OLD.perk_coffee_credit_cents
     AND NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'fundraiser_contributions is append-only; post a REFUND_REVERSAL row instead'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS fundraiser_contributions_immutable ON public.fundraiser_contributions;
CREATE TRIGGER fundraiser_contributions_immutable
  BEFORE UPDATE OR DELETE ON public.fundraiser_contributions
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_fundraiser_contribution();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['loyalty_tiers','customers','fundraiser_campaigns','fundraiser_milestones','inquiries']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_set_updated_at', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
                   t || '_set_updated_at', t);
  END LOOP;
END;
$$;

CREATE OR REPLACE VIEW public.store_credit_balances
WITH (security_invoker = true) AS
SELECT store_id,
       customer_id,
       credit_bucket,
       COALESCE(SUM(amount_cents), 0)::bigint AS balance_cents,
       MAX(created_at) AS last_activity_at
FROM public.store_credit_ledger
GROUP BY store_id, customer_id, credit_bucket;

CREATE OR REPLACE VIEW public.loyalty_points_balances
WITH (security_invoker = true) AS
SELECT store_id,
       customer_id,
       COALESCE(SUM(points_delta), 0)::bigint AS points_balance,
       COALESCE(SUM(qualifying_spend_cents), 0)::bigint AS qualifying_spend_cents,
       MAX(occurred_at) AS last_activity_at
FROM public.loyalty_ledger
GROUP BY store_id, customer_id;

CREATE OR REPLACE VIEW public.fundraiser_campaign_progress
WITH (security_invoker = true) AS
SELECT c.store_id,
       c.id AS fundraiser_campaign_id,
       c.campaign_code,
       c.goal_cents,
       c.online_pledges_cents,
       COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source IN ('ROUND_UP', 'IN_STORE_PRESALE')), 0)::bigint AS in_store_raised_cents,
       c.online_pledges_cents
         + COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source IN ('ROUND_UP', 'IN_STORE_PRESALE')), 0)::bigint AS combined_raised_cents,
       COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source = 'MANUAL'), 0)::bigint AS manual_raised_cents
FROM public.fundraiser_campaigns c
LEFT JOIN public.fundraiser_contributions fc
  ON fc.store_id = c.store_id AND fc.fundraiser_campaign_id = c.id
GROUP BY c.store_id, c.id, c.campaign_code, c.goal_cents, c.online_pledges_cents;

CREATE OR REPLACE VIEW public.widget_catalog_public
WITH (security_invoker = true) AS
SELECT store_id, id AS catalog_item_id, title, subtitle, author, isbn_13, item_type,
       condition_grade, retail_price_cents, price_variable,
       CASE WHEN shelf_bin = 'ONL-HOLD-01' THEN NULL ELSE shelf_section END AS shelf_section,
       qty_on_hand, online_status, shelf_bin
FROM public.catalog_items
WHERE is_sample = false AND archived_at IS NULL
  AND COALESCE(shelf_bin, '') NOT IN ('INTAKE-01', 'BACK-01', 'SPEC-ORD-01');

CREATE OR REPLACE VIEW public.widget_store_profile_public
WITH (security_invoker = true) AS
SELECT id AS store_id, slug, display_name, address, hours_text, holiday_closures, public_phone,
       public_email, website_url, coffee_bar_live
FROM public.stores;

CREATE OR REPLACE FUNCTION public.refresh_fundraiser_milestones(p_store_id uuid, p_campaign_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raised bigint;
  v_count integer;
BEGIN
  SELECT combined_raised_cents INTO v_raised
  FROM public.fundraiser_campaign_progress
  WHERE store_id = p_store_id AND fundraiser_campaign_id = p_campaign_id;

  UPDATE public.fundraiser_milestones
     SET unlocked_at = now()
   WHERE store_id = p_store_id
     AND fundraiser_campaign_id = p_campaign_id
     AND unlocked_at IS NULL
     AND threshold_cents <= COALESCE(v_raised, 0);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.fulfill_fundraiser_perk(p_store_id uuid, p_contribution_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT app_private.has_store_role(p_store_id, ARRAY['OWNER','CO_OWNER_MANAGER']) THEN
    RAISE EXCEPTION 'manager role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM set_config('app.allow_perk_fulfillment', 'on', true);
  UPDATE public.fundraiser_contributions
     SET perk_fulfilled_at = now(), perk_fulfilled_by = app_private.current_sub()
   WHERE store_id = p_store_id AND id = p_contribution_id AND perk_fulfilled_at IS NULL;
  PERFORM set_config('app.allow_perk_fulfillment', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_fundraiser_milestones(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refresh_fundraiser_milestones(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.fulfill_fundraiser_perk(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fulfill_fundraiser_perk(uuid, uuid) TO authenticated;

ALTER TABLE public.store_public_keys          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_tiers              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fundraiser_campaigns       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fundraiser_milestones      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_ledger             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fundraiser_contributions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_credit_ledger        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inquiries                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inquiry_messages           ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customers_select_member ON public.customers;
CREATE POLICY customers_select_member ON public.customers FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS loyalty_tiers_select_member ON public.loyalty_tiers;
CREATE POLICY loyalty_tiers_select_member ON public.loyalty_tiers FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS loyalty_ledger_select_member ON public.loyalty_ledger;
CREATE POLICY loyalty_ledger_select_member ON public.loyalty_ledger FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS store_credit_ledger_select_member ON public.store_credit_ledger;
CREATE POLICY store_credit_ledger_select_member ON public.store_credit_ledger FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS inquiries_select_member ON public.inquiries;
CREATE POLICY inquiries_select_member ON public.inquiries FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS inquiry_messages_select_member ON public.inquiry_messages;
CREATE POLICY inquiry_messages_select_member ON public.inquiry_messages FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS fundraiser_campaigns_select_member ON public.fundraiser_campaigns;
CREATE POLICY fundraiser_campaigns_select_member ON public.fundraiser_campaigns FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS fundraiser_milestones_select_member ON public.fundraiser_milestones;
CREATE POLICY fundraiser_milestones_select_member ON public.fundraiser_milestones FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS fundraiser_contributions_select_member ON public.fundraiser_contributions;
CREATE POLICY fundraiser_contributions_select_member ON public.fundraiser_contributions FOR SELECT TO authenticated
  USING (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS store_public_keys_select_owner ON public.store_public_keys;
CREATE POLICY store_public_keys_select_owner ON public.store_public_keys FOR SELECT TO authenticated
  USING (app_private.has_store_role(store_id, ARRAY['OWNER']));

DROP POLICY IF EXISTS customers_insert_member ON public.customers;
CREATE POLICY customers_insert_member ON public.customers FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS customers_update_member ON public.customers;
CREATE POLICY customers_update_member ON public.customers FOR UPDATE TO authenticated
  USING (app_private.is_store_member(store_id)) WITH CHECK (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS inquiries_insert_member ON public.inquiries;
CREATE POLICY inquiries_insert_member ON public.inquiries FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS inquiries_update_member ON public.inquiries;
CREATE POLICY inquiries_update_member ON public.inquiries FOR UPDATE TO authenticated
  USING (app_private.is_store_member(store_id)) WITH CHECK (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS inquiry_messages_insert_member ON public.inquiry_messages;
CREATE POLICY inquiry_messages_insert_member ON public.inquiry_messages FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id));

DROP POLICY IF EXISTS loyalty_ledger_insert_member ON public.loyalty_ledger;
CREATE POLICY loyalty_ledger_insert_member ON public.loyalty_ledger FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id));
DROP POLICY IF EXISTS store_credit_ledger_insert_member ON public.store_credit_ledger;
CREATE POLICY store_credit_ledger_insert_member ON public.store_credit_ledger FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id)
              AND (entry_type <> 'ADJUSTMENT'
                   OR app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER'])));
DROP POLICY IF EXISTS fundraiser_contributions_insert_member ON public.fundraiser_contributions;
CREATE POLICY fundraiser_contributions_insert_member ON public.fundraiser_contributions FOR INSERT TO authenticated
  WITH CHECK (app_private.is_store_member(store_id));

DROP POLICY IF EXISTS loyalty_tiers_write_manager ON public.loyalty_tiers;
CREATE POLICY loyalty_tiers_write_manager ON public.loyalty_tiers FOR ALL TO authenticated
  USING (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']))
  WITH CHECK (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']));
DROP POLICY IF EXISTS fundraiser_campaigns_write_manager ON public.fundraiser_campaigns;
CREATE POLICY fundraiser_campaigns_write_manager ON public.fundraiser_campaigns FOR ALL TO authenticated
  USING (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']))
  WITH CHECK (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']));
DROP POLICY IF EXISTS fundraiser_milestones_write_manager ON public.fundraiser_milestones;
CREATE POLICY fundraiser_milestones_write_manager ON public.fundraiser_milestones FOR ALL TO authenticated
  USING (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']))
  WITH CHECK (app_private.has_store_role(store_id, ARRAY['OWNER','CO_OWNER_MANAGER']));
DROP POLICY IF EXISTS store_public_keys_write_owner ON public.store_public_keys;
CREATE POLICY store_public_keys_write_owner ON public.store_public_keys FOR ALL TO authenticated
  USING (app_private.has_store_role(store_id, ARRAY['OWNER']))
  WITH CHECK (app_private.has_store_role(store_id, ARRAY['OWNER']));

REVOKE ALL ON public.store_public_keys, public.loyalty_tiers, public.customers,
  public.fundraiser_campaigns, public.fundraiser_milestones, public.loyalty_ledger,
  public.fundraiser_contributions, public.store_credit_ledger, public.inquiries,
  public.inquiry_messages FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.customers, public.inquiries TO authenticated;
GRANT SELECT, INSERT ON public.inquiry_messages, public.loyalty_ledger,
  public.store_credit_ledger, public.fundraiser_contributions TO authenticated;
GRANT SELECT ON public.loyalty_tiers, public.fundraiser_campaigns, public.fundraiser_milestones TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.loyalty_tiers, public.fundraiser_campaigns, public.fundraiser_milestones TO authenticated;
GRANT SELECT ON public.store_credit_balances, public.loyalty_points_balances, public.fundraiser_campaign_progress TO authenticated;
GRANT SELECT ON public.widget_catalog_public, public.widget_store_profile_public TO authenticated, service_role;

UPDATE public.stores
   SET public_phone = COALESCE(public_phone, '(830) 367-7853'),
       public_email = COALESCE(public_email, 'info@theprintedpage-ingram.com'),
       website_url = COALESCE(website_url, 'https://www.theprintedpage-ingram.com/'),
       hours_text = COALESCE(hours_text, 'Tuesday–Saturday, 10:00 AM–5:00 PM CT. Closed Sunday and Monday.'),
       holiday_closures = COALESCE(holiday_closures, 'Closed December 24, 25, and 31, 2026.'),
       coffee_bar_live = false,
       address = '610 Highway 39, Unit B, Ingram, TX 78025'
 WHERE slug = 'the-printed-page-ingram';

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
