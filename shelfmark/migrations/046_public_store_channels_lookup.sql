-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Signed-out public channel links cannot read FORCE RLS store tables without tenant context.
-- This lookup returns only public, enabled channel links for open stores.

CREATE OR REPLACE FUNCTION app_private.public_store_channels(p_slug text)
RETURNS TABLE (
  id uuid,
  kind text,
  label text,
  url text,
  is_public boolean,
  is_enabled boolean,
  sort_order integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.id,
    c.kind,
    c.label,
    c.url,
    c.is_public,
    c.is_enabled,
    c.sort_order
  FROM public.stores s
  JOIN public.store_channels c ON c.store_id = s.id
  WHERE s.slug = p_slug
    AND s.closed_at IS NULL
    AND c.is_public = true
    AND c.is_enabled = true
  ORDER BY c.sort_order, c.label;
$$;

REVOKE ALL ON FUNCTION app_private.public_store_channels(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.public_store_channels(text) TO cypressbound_app;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
