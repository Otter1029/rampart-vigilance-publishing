-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Tighten membership writes, hide wholesale settings from public readers,
-- limit customer access to public store content, and record refund keys.

ALTER TABLE public.store_subscriptions
  ADD COLUMN IF NOT EXISTS last_stripe_event_created bigint;

CREATE TABLE IF NOT EXISTS public.payment_refund_requests (
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  payment_id uuid NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, idempotency_key)
);

ALTER TABLE public.payment_refund_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_refund_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payment_refund_requests_tenant ON public.payment_refund_requests;
CREATE POLICY payment_refund_requests_tenant ON public.payment_refund_requests
  FOR ALL TO cypressbound_app, authenticated
  USING (store_id = app_private.current_store_id())
  WITH CHECK (store_id = app_private.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_refund_requests TO cypressbound_app, authenticated;
REVOKE ALL ON public.payment_refund_requests FROM anon;

DROP POLICY IF EXISTS store_memberships_tenant ON public.store_memberships;
DROP POLICY IF EXISTS store_memberships_owner_write ON public.store_memberships;
DROP POLICY IF EXISTS store_memberships_self_profile ON public.store_memberships;

CREATE POLICY store_memberships_owner_write ON public.store_memberships
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

CREATE POLICY store_memberships_self_profile ON public.store_memberships
  FOR UPDATE TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND user_sub = app_private.current_user_sub()
    AND app_private.is_store_member(store_id)
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND user_sub = app_private.current_user_sub()
    AND app_private.is_store_member(store_id)
  );

CREATE OR REPLACE FUNCTION app_private.guard_membership_access_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF app_private.current_sub() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND (
       NEW.role IS DISTINCT FROM OLD.role
       OR NEW.user_sub IS DISTINCT FROM OLD.user_sub
       OR NEW.store_id IS DISTINCT FROM OLD.store_id
     )
     AND NOT app_private.has_store_role(NEW.store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER']) THEN
    RAISE EXCEPTION 'Only an owner or manager can change staff access.';
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.access_status IS DISTINCT FROM OLD.access_status
     AND NOT app_private.has_store_role(NEW.store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
     AND NOT (
       OLD.user_sub = app_private.current_sub()
       AND OLD.access_status = 'PENDING'
       AND NEW.access_status = 'ACTIVE'
       AND NEW.role IS NOT DISTINCT FROM OLD.role
     ) THEN
    RAISE EXCEPTION 'Only an owner or manager can change staff access.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS store_memberships_guard_access ON public.store_memberships;
CREATE TRIGGER store_memberships_guard_access
  BEFORE UPDATE ON public.store_memberships
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_membership_access_change();

DROP POLICY IF EXISTS store_wholesale_settings_read ON public.store_wholesale_settings;
CREATE POLICY store_wholesale_settings_read ON public.store_wholesale_settings
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'store_channels', 'store_announcements', 'store_social_drafts', 'store_social_connectors'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_tenant', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_member', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_customer_read', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO cypressbound_app, authenticated
         USING (
           store_id = app_private.current_store_id()
           AND app_private.is_store_member(store_id)
         )
         WITH CHECK (
           store_id = app_private.current_store_id()
           AND app_private.is_store_member(store_id)
         )',
      tenant_table || '_member',
      tenant_table
    );
  END LOOP;
END $$;

CREATE POLICY store_channels_customer_read ON public.store_channels
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.current_sub() LIKE 'customer:%'
  );

CREATE POLICY store_announcements_customer_read ON public.store_announcements
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.current_sub() LIKE 'customer:%'
  );

CREATE OR REPLACE FUNCTION app_private.close_store_staff_access(p_store_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  member record;
BEGIN
  FOR member IN
    SELECT DISTINCT m.user_sub
      FROM public.store_memberships m
     WHERE m.store_id = p_store_id
  LOOP
    PERFORM app_private.staff_revoke_store_access(member.user_sub, p_store_id);
  END LOOP;

  UPDATE public.staff_auth_tokens t
     SET revoked_at = coalesce(t.revoked_at, now())
   WHERE t.revoked_at IS NULL
     AND t.used_at IS NULL
     AND (
       t.store_id = p_store_id
       OR (
         t.store_id IS NULL
         AND EXISTS (
           SELECT 1
             FROM public.staff_accounts a
             JOIN public.store_memberships m ON m.user_sub = a.user_sub
            WHERE a.id = t.account_id
              AND m.store_id = p_store_id
         )
       )
     );

  UPDATE public.customer_refresh_tokens
     SET revoked_at = coalesce(revoked_at, now())
   WHERE store_id = p_store_id
     AND revoked_at IS NULL;

  DELETE FROM public.staff_invites WHERE store_id = p_store_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.public_catalog_search(p_slug text, p_query text)
RETURNS TABLE (
  title text,
  author text,
  isbn text,
  condition text,
  retail_price_cents integer,
  in_stock boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT c.title,
         c.author,
         c.isbn_13,
         c.condition_grade,
         CASE WHEN c.price_variable THEN NULL ELSE c.retail_price_cents END,
         c.qty_on_hand > 0
    FROM public.catalog_items c
    JOIN public.stores s ON s.id = c.store_id
   WHERE s.slug = p_slug
     AND s.closed_at IS NULL
     AND c.archived_at IS NULL
     AND c.is_sample = false
     AND COALESCE(c.shelf_bin, '') NOT IN ('INTAKE-01', 'BACK-01', 'SPEC-ORD-01', 'ONL-HOLD-01')
     AND length(trim(p_query)) > 0
     AND (
       c.title ILIKE '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%'
       OR coalesce(c.author, '') ILIKE '%' || replace(replace(trim(p_query), '%', ''), '_', '') || '%'
       OR c.isbn_13 = regexp_replace(trim(p_query), '[^0-9Xx]', '', 'g')
     )
   ORDER BY (c.qty_on_hand > 0) DESC, c.title
   LIMIT 10;
$$;

REVOKE ALL ON FUNCTION app_private.public_catalog_search(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.public_catalog_search(text, text) TO cypressbound_app, authenticated;

CREATE OR REPLACE FUNCTION app_private.public_partner_links(p_store_id uuid)
RETURNS TABLE (
  bookshop_org_url text,
  libro_fm_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT w.bookshop_org_url, w.libro_fm_url
    FROM public.store_wholesale_settings w
    JOIN public.stores s ON s.id = w.store_id
   WHERE w.store_id = p_store_id
     AND s.closed_at IS NULL;
$$;

REVOKE ALL ON FUNCTION app_private.public_partner_links(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.public_partner_links(uuid) TO cypressbound_app, authenticated;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
