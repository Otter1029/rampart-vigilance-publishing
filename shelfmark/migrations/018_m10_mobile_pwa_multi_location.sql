-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 10: store organizations, inter-store transfers, and organization-scoped RLS.

CREATE TABLE IF NOT EXISTS public.store_organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_name text NOT NULL,
  slug text NOT NULL UNIQUE,
  owner_sub text NOT NULL,
  shared_loyalty_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.store_organizations(id) ON DELETE CASCADE,
  store_id uuid NOT NULL UNIQUE REFERENCES public.stores(id) ON DELETE CASCADE,
  branch_label text,
  is_primary boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inter_store_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.store_organizations(id) ON DELETE CASCADE,
  from_store_id uuid NOT NULL REFERENCES public.stores(id),
  to_store_id uuid NOT NULL REFERENCES public.stores(id),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELED')),
  transfer_ref text,
  notes text,
  created_by text,
  shipped_at timestamptz,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_store_id <> to_store_id)
);

CREATE TABLE IF NOT EXISTS public.inter_store_transfer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES public.inter_store_transfers(id) ON DELETE CASCADE,
  isbn text,
  title text NOT NULL,
  condition_code text,
  qty integer NOT NULL CHECK (qty >= 1),
  unit_cost_cents integer,
  received_qty integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS organization_stores_org_idx
  ON public.organization_stores (organization_id, store_id);
CREATE INDEX IF NOT EXISTS inter_store_transfers_org_idx
  ON public.inter_store_transfers (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inter_store_transfer_items_transfer_idx
  ON public.inter_store_transfer_items (transfer_id);

CREATE OR REPLACE FUNCTION app_private.store_in_organization(p_organization_id uuid, p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.organization_stores os
     WHERE os.organization_id = p_organization_id
       AND os.store_id = p_store_id
  );
$$;

CREATE OR REPLACE FUNCTION app_private.member_of_organization(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.organization_stores os
      JOIN public.store_memberships m ON m.store_id = os.store_id
     WHERE os.organization_id = p_organization_id
       AND m.user_sub = app_private.current_sub()
  );
$$;

CREATE OR REPLACE FUNCTION app_private.manages_organization(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.organization_stores os
      JOIN public.store_memberships m ON m.store_id = os.store_id
     WHERE os.organization_id = p_organization_id
       AND m.user_sub = app_private.current_sub()
       AND m.role IN ('OWNER', 'CO_OWNER_MANAGER')
  );
$$;

CREATE OR REPLACE FUNCTION app_private.owns_organization(org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.store_organizations o
     WHERE o.id = org_id
       AND o.owner_sub = app_private.current_sub()
  );
$$;

CREATE OR REPLACE FUNCTION app_private.organization_visible(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.current_store_id() IS NOT NULL
     AND app_private.store_in_organization(p_organization_id, app_private.current_store_id())
     AND (
       app_private.current_sub() IS NULL
       OR app_private.member_of_organization(p_organization_id)
     );
$$;

CREATE OR REPLACE FUNCTION app_private.organization_slug_taken(p_slug text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.store_organizations WHERE slug = p_slug);
$$;

CREATE OR REPLACE FUNCTION app_private.store_grouped(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_stores WHERE store_id = p_store_id);
$$;

CREATE OR REPLACE FUNCTION app_private.organization_store_directory(p_organization_id uuid)
RETURNS TABLE (
  store_id uuid,
  branch_label text,
  is_primary boolean,
  display_name text,
  slug text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT os.store_id, os.branch_label, os.is_primary, s.display_name, s.slug
    FROM public.organization_stores os
    JOIN public.stores s ON s.id = os.store_id
   WHERE os.organization_id = p_organization_id
     AND app_private.organization_visible(p_organization_id)
   ORDER BY os.is_primary DESC, s.display_name;
$$;

GRANT EXECUTE ON FUNCTION app_private.store_in_organization(uuid, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.member_of_organization(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.manages_organization(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.owns_organization(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.organization_visible(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.organization_store_directory(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.organization_slug_taken(text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.store_grouped(uuid) TO cypressbound_app, authenticated;

ALTER TABLE public.store_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.organization_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_stores FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inter_store_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inter_store_transfers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inter_store_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inter_store_transfer_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_organizations_read ON public.store_organizations;
CREATE POLICY store_organizations_read ON public.store_organizations
  FOR SELECT TO cypressbound_app, authenticated
  USING (app_private.organization_visible(id));

DROP POLICY IF EXISTS store_organizations_write ON public.store_organizations;
CREATE POLICY store_organizations_write ON public.store_organizations
  FOR ALL TO cypressbound_app, authenticated
  USING (
    owner_sub = app_private.current_sub()
    OR app_private.manages_organization(id)
  )
  WITH CHECK (
    owner_sub = app_private.current_sub()
    AND app_private.current_sub() IS NOT NULL
  );

DROP POLICY IF EXISTS organization_stores_read ON public.organization_stores;
CREATE POLICY organization_stores_read ON public.organization_stores
  FOR SELECT TO cypressbound_app, authenticated
  USING (app_private.organization_visible(organization_id));

DROP POLICY IF EXISTS organization_stores_write ON public.organization_stores;
CREATE POLICY organization_stores_write ON public.organization_stores
  FOR ALL TO cypressbound_app, authenticated
  USING (app_private.manages_organization(organization_id))
  WITH CHECK (
    app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
    AND (
      app_private.manages_organization(organization_id)
      OR (
        store_id = app_private.current_store_id()
        AND app_private.owns_organization(organization_id)
      )
    )
  );

DROP POLICY IF EXISTS inter_store_transfers_read ON public.inter_store_transfers;
CREATE POLICY inter_store_transfers_read ON public.inter_store_transfers
  FOR SELECT TO cypressbound_app, authenticated
  USING (app_private.organization_visible(organization_id));

DROP POLICY IF EXISTS inter_store_transfers_write ON public.inter_store_transfers;
CREATE POLICY inter_store_transfers_write ON public.inter_store_transfers
  FOR ALL TO cypressbound_app, authenticated
  USING (app_private.manages_organization(organization_id))
  WITH CHECK (
    app_private.manages_organization(organization_id)
    AND from_store_id <> to_store_id
    AND app_private.store_in_organization(organization_id, from_store_id)
    AND app_private.store_in_organization(organization_id, to_store_id)
  );

DROP POLICY IF EXISTS inter_store_transfer_items_read ON public.inter_store_transfer_items;
CREATE POLICY inter_store_transfer_items_read ON public.inter_store_transfer_items
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.inter_store_transfers t
       WHERE t.id = transfer_id
         AND app_private.organization_visible(t.organization_id)
    )
  );

DROP POLICY IF EXISTS inter_store_transfer_items_write ON public.inter_store_transfer_items;
CREATE POLICY inter_store_transfer_items_write ON public.inter_store_transfer_items
  FOR ALL TO cypressbound_app, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.inter_store_transfers t
       WHERE t.id = transfer_id
         AND app_private.manages_organization(t.organization_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.inter_store_transfers t
       WHERE t.id = transfer_id
         AND app_private.manages_organization(t.organization_id)
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_organizations TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_stores TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inter_store_transfers TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inter_store_transfer_items TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_organizations FROM anon;
REVOKE ALL ON public.organization_stores FROM anon;
REVOKE ALL ON public.inter_store_transfers FROM anon;
REVOKE ALL ON public.inter_store_transfer_items FROM anon;

INSERT INTO public.store_organizations (org_name, slug, owner_sub, shared_loyalty_enabled)
SELECT 'The Printed Page', 'the-printed-page', 'flagship-seed', true
WHERE NOT EXISTS (SELECT 1 FROM public.store_organizations WHERE slug = 'the-printed-page');

INSERT INTO public.organization_stores (organization_id, store_id, branch_label, is_primary)
SELECT o.id, s.id, 'Ingram flagship', true
  FROM public.store_organizations o
  JOIN public.stores s ON s.slug = 'the-printed-page-ingram'
 WHERE o.slug = 'the-printed-page'
ON CONFLICT (store_id) DO NOTHING;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
