-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Per-store newsletter subscribers, campaigns, and send snapshots.

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254),
  name text,
  status text NOT NULL DEFAULT 'SUBSCRIBED' CHECK (status IN ('SUBSCRIBED', 'UNSUBSCRIBED')),
  source text NOT NULL CHECK (source IN ('COUNTER', 'STOREFRONT', 'CUSTOMER_PROFILE', 'IMPORT')),
  unsubscribe_token text NOT NULL,
  subscribed_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, email),
  UNIQUE (unsubscribe_token)
);

CREATE TABLE IF NOT EXISTS public.newsletter_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  body_markdown text NOT NULL CHECK (char_length(body_markdown) BETWEEN 1 AND 20000),
  featured_item_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(featured_item_ids) = 'array'),
  featured_events jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(featured_events) = 'array'),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SENT', 'QUEUED', 'EXPORTED')),
  delivery_mode text CHECK (delivery_mode IS NULL OR delivery_mode IN ('PROVIDER', 'LOCAL_LOG', 'CSV_EXPORT')),
  recipient_count integer NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  sent_by_sub text,
  sent_by_name text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.newsletter_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.newsletter_campaigns(id) ON DELETE CASCADE,
  subscriber_id uuid NOT NULL REFERENCES public.newsletter_subscribers(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text,
  unsubscribe_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, subscriber_id)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_store_status
  ON public.newsletter_subscribers (store_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_newsletter_campaigns_store_created
  ON public.newsletter_campaigns (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_newsletter_campaign_recipients_campaign
  ON public.newsletter_campaign_recipients (store_id, campaign_id);

ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_subscribers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaigns FORCE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaign_recipients FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS newsletter_subscribers_read ON public.newsletter_subscribers;
CREATE POLICY newsletter_subscribers_read ON public.newsletter_subscribers
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.is_store_member(store_id)
      OR current_setting('app.current_role', true) = 'PUBLIC'
    )
  );

DROP POLICY IF EXISTS newsletter_subscribers_write ON public.newsletter_subscribers;
CREATE POLICY newsletter_subscribers_write ON public.newsletter_subscribers
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
      OR current_setting('app.current_role', true) = 'PUBLIC'
    )
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND (
      app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
      OR current_setting('app.current_role', true) = 'PUBLIC'
    )
  );

DROP POLICY IF EXISTS newsletter_campaigns_read ON public.newsletter_campaigns;
CREATE POLICY newsletter_campaigns_read ON public.newsletter_campaigns
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS newsletter_campaigns_write ON public.newsletter_campaigns;
CREATE POLICY newsletter_campaigns_write ON public.newsletter_campaigns
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS newsletter_campaign_recipients_read ON public.newsletter_campaign_recipients;
CREATE POLICY newsletter_campaign_recipients_read ON public.newsletter_campaign_recipients
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS newsletter_campaign_recipients_write ON public.newsletter_campaign_recipients;
CREATE POLICY newsletter_campaign_recipients_write ON public.newsletter_campaign_recipients
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.newsletter_subscribers TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.newsletter_campaigns TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.newsletter_campaign_recipients TO cypressbound_app, authenticated;
REVOKE ALL ON public.newsletter_subscribers FROM anon;
REVOKE ALL ON public.newsletter_campaigns FROM anon;
REVOKE ALL ON public.newsletter_campaign_recipients FROM anon;
