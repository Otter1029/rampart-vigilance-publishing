-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Tighten organization_stores writes so a store can join only an organization it owns or already manages.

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

GRANT EXECUTE ON FUNCTION app_private.owns_organization(uuid) TO cypressbound_app, authenticated;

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
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
