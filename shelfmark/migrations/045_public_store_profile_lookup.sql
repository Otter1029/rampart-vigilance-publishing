-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Signed-out public store pages cannot read FORCE RLS store tables without tenant context.
-- This lookup returns only public store and branding fields for open stores.

CREATE OR REPLACE FUNCTION app_private.public_store_profile(p_slug text)
RETURNS TABLE (
  store_id uuid,
  slug text,
  display_name text,
  tagline text,
  about_text text,
  address text,
  public_phone text,
  public_email text,
  hours_text text,
  hours_json jsonb,
  logo_storage_key text,
  logo_mime text,
  primary_hex text,
  accent_hex text,
  surface_hex text,
  ink_hex text,
  website_url text,
  instagram_url text,
  facebook_url text,
  x_url text,
  tiktok_url text,
  coffee_bar_live boolean,
  white_label_tier text,
  hide_powered_by boolean,
  receipt_footer text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    s.id AS store_id,
    s.slug,
    coalesce(b.display_name, s.display_name) AS display_name,
    b.tagline,
    b.about_text,
    s.address,
    s.public_phone,
    s.public_email,
    s.hours_text,
    s.hours_json,
    b.logo_storage_key,
    b.logo_mime,
    coalesce(b.primary_hex, '#173B2D') AS primary_hex,
    coalesce(b.accent_hex, '#C59B27') AS accent_hex,
    coalesce(b.surface_hex, '#F6F2E8') AS surface_hex,
    coalesce(b.ink_hex, '#18221D') AS ink_hex,
    b.website_url,
    b.instagram_url,
    b.facebook_url,
    b.x_url,
    b.tiktok_url,
    s.coffee_bar_live,
    coalesce(b.white_label_tier, 'STANDARD') AS white_label_tier,
    coalesce(b.hide_powered_by, false) AS hide_powered_by,
    b.receipt_footer
  FROM public.stores s
  LEFT JOIN public.store_branding b ON b.store_id = s.id
  WHERE s.slug = p_slug
    AND s.closed_at IS NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.public_store_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.public_store_profile(text) TO cypressbound_app;
