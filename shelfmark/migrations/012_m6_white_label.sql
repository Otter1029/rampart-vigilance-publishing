-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 6: per-store white-label branding and custom domains.

GRANT EXECUTE ON FUNCTION app_private.current_sub() TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.current_store_id() TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_store_member(uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.has_store_role(uuid, text[]) TO cypressbound_app, authenticated;

CREATE TABLE IF NOT EXISTS public.store_branding (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  tagline text,
  logo_storage_key text,
  logo_mime text CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/webp', 'image/jpeg')),
  primary_hex text NOT NULL DEFAULT '#173B2D' CHECK (primary_hex ~ '^#[0-9A-Fa-f]{6}$'),
  accent_hex text NOT NULL DEFAULT '#C59B27' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  surface_hex text NOT NULL DEFAULT '#F6F2E8' CHECK (surface_hex ~ '^#[0-9A-Fa-f]{6}$'),
  ink_hex text NOT NULL DEFAULT '#18221D' CHECK (ink_hex ~ '^#[0-9A-Fa-f]{6}$'),
  white_label_tier text NOT NULL DEFAULT 'STANDARD' CHECK (white_label_tier IN ('STANDARD', 'PRO')),
  hide_powered_by boolean NOT NULL DEFAULT false,
  receipt_footer text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_hide_powered_by_requires_pro CHECK (NOT hide_powered_by OR white_label_tier = 'PRO')
);

CREATE TABLE IF NOT EXISTS public.store_custom_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  hostname text NOT NULL UNIQUE CHECK (
    hostname ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
  ),
  verification_txt text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_DNS' CHECK (status IN ('PENDING_DNS', 'VERIFIED', 'ACTIVE', 'DISABLED')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id)
);

ALTER TABLE public.store_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_branding FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_custom_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_custom_domains FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_branding_read ON public.store_branding;
CREATE POLICY store_branding_read ON public.store_branding
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.current_sub() IS NULL
      OR app_private.is_store_member(store_id)
      OR app_private.current_sub() LIKE 'customer:%'
    )
  );

DROP POLICY IF EXISTS store_branding_write ON public.store_branding;
CREATE POLICY store_branding_write ON public.store_branding
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS store_custom_domains_owner ON public.store_custom_domains;
CREATE POLICY store_custom_domains_owner ON public.store_custom_domains
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_branding TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_custom_domains TO cypressbound_app, authenticated;
REVOKE ALL ON public.store_branding FROM anon;
REVOKE ALL ON public.store_custom_domains FROM anon;

CREATE OR REPLACE VIEW public.v_public_store_branding
WITH (security_invoker = true) AS
SELECT
  s.slug,
  b.display_name,
  b.tagline,
  (b.logo_storage_key IS NOT NULL) AS has_logo,
  b.primary_hex,
  b.accent_hex,
  b.surface_hex,
  b.ink_hex,
  b.white_label_tier,
  b.hide_powered_by,
  b.receipt_footer,
  s.address,
  s.public_email,
  s.coffee_bar_live
FROM public.store_branding b
JOIN public.stores s ON s.id = b.store_id;

GRANT SELECT ON public.v_public_store_branding TO cypressbound_app, authenticated;

INSERT INTO public.store_branding (
  store_id, display_name, tagline, primary_hex, accent_hex, surface_hex, ink_hex,
  white_label_tier, hide_powered_by, receipt_footer
)
SELECT
  s.id,
  'The Printed Page',
  'Independent bookstore in Ingram, TX',
  '#173B2D',
  '#C59B27',
  '#F6F2E8',
  '#18221D',
  'STANDARD',
  false,
  '610 Highway 39, Unit B, Ingram, TX 78025 · info@theprintedpage-ingram.com'
FROM public.stores s
WHERE s.slug = 'the-printed-page-ingram'
  AND NOT EXISTS (SELECT 1 FROM public.store_branding b WHERE b.store_id = s.id);

UPDATE public.stores
   SET coffee_bar_live = false,
       public_email = 'info@theprintedpage-ingram.com',
       address = '610 Highway 39, Unit B, Ingram, TX 78025'
 WHERE slug = 'the-printed-page-ingram';
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
