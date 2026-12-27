-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Public store profile fields for the about page. Social links must be https URLs.

ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS about_text text;
ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS website_url text;
ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS instagram_url text;
ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS facebook_url text;
ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS x_url text;
ALTER TABLE public.store_branding ADD COLUMN IF NOT EXISTS tiktok_url text;

ALTER TABLE public.store_branding DROP CONSTRAINT IF EXISTS store_branding_website_url_https;
ALTER TABLE public.store_branding DROP CONSTRAINT IF EXISTS store_branding_instagram_url_https;
ALTER TABLE public.store_branding DROP CONSTRAINT IF EXISTS store_branding_facebook_url_https;
ALTER TABLE public.store_branding DROP CONSTRAINT IF EXISTS store_branding_x_url_https;
ALTER TABLE public.store_branding DROP CONSTRAINT IF EXISTS store_branding_tiktok_url_https;

ALTER TABLE public.store_branding
  ADD CONSTRAINT store_branding_website_url_https
  CHECK (website_url IS NULL OR website_url ~ '^https://');
ALTER TABLE public.store_branding
  ADD CONSTRAINT store_branding_instagram_url_https
  CHECK (instagram_url IS NULL OR instagram_url ~ '^https://');
ALTER TABLE public.store_branding
  ADD CONSTRAINT store_branding_facebook_url_https
  CHECK (facebook_url IS NULL OR facebook_url ~ '^https://');
ALTER TABLE public.store_branding
  ADD CONSTRAINT store_branding_x_url_https
  CHECK (x_url IS NULL OR x_url ~ '^https://');
ALTER TABLE public.store_branding
  ADD CONSTRAINT store_branding_tiktok_url_https
  CHECK (tiktok_url IS NULL OR tiktok_url ~ '^https://');

UPDATE public.stores
   SET street_address = COALESCE(street_address, '610 Highway 39'),
       unit = COALESCE(unit, 'Unit B'),
       city = COALESCE(city, 'Ingram'),
       region = COALESCE(region, 'TX'),
       postal_code = COALESCE(postal_code, '78025')
 WHERE is_flagship = true
   AND address LIKE '610 Highway 39%';

UPDATE public.store_branding b
   SET about_text = COALESCE(
     b.about_text,
     'A neighborhood bookstore for readers in the Hill Country. Stop in for new and used books, a quiet hour, and a conversation about what to read next.'
   )
  FROM public.stores s
 WHERE s.id = b.store_id
   AND s.is_flagship = true;
