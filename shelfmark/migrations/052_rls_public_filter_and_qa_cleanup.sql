-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Customer reads of channels and announcements stay limited to public rows.
-- Tenantless login, webhook, widget, and unsubscribe lookups use restricted definer functions.

DROP POLICY IF EXISTS store_channels_customer_read ON public.store_channels;
CREATE POLICY store_channels_customer_read ON public.store_channels
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.current_sub() LIKE 'customer:%'
    AND is_public = true
  );

DROP POLICY IF EXISTS store_announcements_customer_read ON public.store_announcements;
CREATE POLICY store_announcements_customer_read ON public.store_announcements
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.current_sub() LIKE 'customer:%'
    AND is_public = true
  );

-- Inventory history can still point at the stray QA catalog row, so remove those
-- ledger rows before deleting the catalog item.
DELETE FROM public.inventory_ledger
 WHERE EXISTS (
   SELECT 1
     FROM public.catalog_items c
    WHERE c.store_id = inventory_ledger.store_id
      AND c.id = inventory_ledger.catalog_item_id
      AND c.title LIKE '%[QA-PHASE2-TEST]%'
 );

DELETE FROM public.catalog_items WHERE title LIKE '%[QA-PHASE2-TEST]%';

CREATE OR REPLACE FUNCTION app_private.open_store_by_slug(p_slug text)
RETURNS TABLE (id uuid, display_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.display_name
    FROM public.stores s
   WHERE s.slug = p_slug
     AND s.closed_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app_private.store_is_open(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.stores s
     WHERE s.id = p_store_id
       AND s.closed_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION app_private.billing_store_exists(p_store_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id FROM public.stores s WHERE s.id = p_store_id
$$;

CREATE OR REPLACE FUNCTION app_private.customer_magic_link_by_hash(p_hash text)
RETURNS TABLE (
  id uuid,
  store_id uuid,
  account_id uuid,
  expires_at text,
  used_at text,
  store_open boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT l.id,
         l.store_id,
         l.account_id,
         l.expires_at::text,
         l.used_at::text,
         (s.closed_at IS NULL) AS store_open
    FROM public.customer_magic_links l
    JOIN public.stores s ON s.id = l.store_id
   WHERE l.token_hash = p_hash
$$;

CREATE OR REPLACE FUNCTION app_private.customer_refresh_by_hash(p_hash text)
RETURNS TABLE (
  id uuid,
  store_id uuid,
  account_id uuid,
  expires_at text,
  revoked_at text,
  store_open boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT t.id,
         t.store_id,
         t.account_id,
         t.expires_at::text,
         t.revoked_at::text,
         (s.closed_at IS NULL) AS store_open
    FROM public.customer_refresh_tokens t
    JOIN public.stores s ON s.id = t.store_id
   WHERE t.token_hash = p_hash
$$;

CREATE OR REPLACE FUNCTION app_private.public_widget_key(p_slug text, p_key_hash text)
RETURNS TABLE (id uuid, store_id uuid, allowed_origins text[], slug text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT k.id, k.store_id, k.allowed_origins, s.slug
    FROM public.store_public_keys k
    JOIN public.stores s ON s.id = k.store_id
   WHERE k.key_hash = p_key_hash
     AND k.is_active = true
     AND k.revoked_at IS NULL
     AND s.slug = p_slug
     AND s.closed_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app_private.public_widget_origins(p_slug text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT k.allowed_origins
    FROM public.store_public_keys k
    JOIN public.stores s ON s.id = k.store_id
   WHERE s.slug = p_slug
     AND s.closed_at IS NULL
     AND k.is_active = true
     AND k.revoked_at IS NULL
   ORDER BY k.created_at DESC
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION app_private.unsubscribe_consent(p_token text)
RETURNS TABLE (store_id uuid, email_normalized text, account_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT e.store_id, e.email_normalized, e.account_id
    FROM public.customer_email_consent_events e
   WHERE e.unsubscribe_token = p_token
   ORDER BY e.created_at DESC
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION app_private.unsubscribe_store(p_store_id uuid)
RETURNS TABLE (display_name text, address text, public_email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.display_name, s.address, s.public_email
    FROM public.stores s
   WHERE s.id = p_store_id
$$;

CREATE OR REPLACE FUNCTION app_private.staff_mail_store(p_store_id uuid)
RETURNS TABLE (display_name text, address text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.display_name, s.address
    FROM public.stores s
   WHERE s.id = p_store_id
$$;

CREATE OR REPLACE FUNCTION app_private.staff_mail_store_for_sub(p_user_sub text)
RETURNS TABLE (display_name text, address text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.display_name, s.address
    FROM public.store_memberships m
    JOIN public.stores s ON s.id = m.store_id
   WHERE m.user_sub = p_user_sub
     AND coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
   ORDER BY s.is_flagship DESC, s.display_name
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION app_private.open_store_by_slug(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.store_is_open(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.billing_store_exists(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.customer_magic_link_by_hash(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.customer_refresh_by_hash(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.public_widget_key(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.public_widget_origins(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.unsubscribe_consent(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.unsubscribe_store(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_mail_store(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.staff_mail_store_for_sub(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_private.open_store_by_slug(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.store_is_open(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.billing_store_exists(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.customer_magic_link_by_hash(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.customer_refresh_by_hash(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.public_widget_key(text, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.public_widget_origins(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.unsubscribe_consent(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.unsubscribe_store(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_mail_store(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.staff_mail_store_for_sub(text) TO cypressbound_app, authenticated;
