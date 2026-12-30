-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 5: per-store website/social channels, announcements, and draft-only social handoff.

GRANT EXECUTE ON FUNCTION app_private.current_sub() TO cypressbound_app, authenticated;

CREATE TABLE IF NOT EXISTS public.store_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'WEBSITE', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'X', 'THREADS',
    'GOOGLE_BUSINESS', 'YOUTUBE', 'BOOKSHOP', 'GOODREADS', 'CUSTOM'
  )),
  label text NOT NULL,
  url text NOT NULL CHECK (url ~ '^https://'),
  is_public boolean NOT NULL DEFAULT false,
  is_enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS store_channels_one_kind_idx
  ON public.store_channels (store_id, kind)
  WHERE kind <> 'CUSTOM';

CREATE TABLE IF NOT EXISTS public.store_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('CLOSURE', 'EVENT', 'GENERAL')),
  title text NOT NULL,
  body text NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  is_public boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.store_social_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  source_kind text NOT NULL CHECK (source_kind IN ('NEW_ARRIVAL', 'STAFF_PICK', 'ANNOUNCEMENT')),
  catalog_item_id uuid,
  announcement_id uuid,
  caption text NOT NULL,
  handoff_target text NOT NULL DEFAULT 'META' CHECK (handoff_target IN ('META', 'FACEBOOK', 'X', 'BUFFER', 'WEBHOOK')),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status = 'DRAFT'),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS public.store_social_connectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('BUFFER', 'WEBHOOK')),
  secret_encrypted text,
  webhook_url text CHECK (webhook_url IS NULL OR webhook_url ~ '^https://'),
  draft_only_locked boolean NOT NULL DEFAULT true CHECK (draft_only_locked = true),
  is_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, provider),
  UNIQUE (store_id, id)
);

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'store_channels', 'store_announcements', 'store_social_drafts', 'store_social_connectors'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tenant_table || '_tenant', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO cypressbound_app, authenticated
         USING (
           store_id = app_private.current_store_id()
           AND (
             app_private.current_sub() IS NULL
             OR EXISTS (
               SELECT 1 FROM public.store_memberships m
               WHERE m.store_id = %I.store_id
                 AND m.user_sub = app_private.current_sub()
             )
             OR app_private.current_sub() LIKE ''customer:%%''
           )
         )
         WITH CHECK (
           store_id = app_private.current_store_id()
           AND (
             app_private.current_sub() IS NULL
             OR EXISTS (
               SELECT 1 FROM public.store_memberships m
               WHERE m.store_id = %I.store_id
                 AND m.user_sub = app_private.current_sub()
             )
             OR app_private.current_sub() LIKE ''customer:%%''
           )
         )',
      tenant_table || '_tenant',
      tenant_table,
      tenant_table,
      tenant_table
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO cypressbound_app, authenticated', tenant_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tenant_table);
  END LOOP;
END $$;

INSERT INTO public.store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
SELECT s.id, 'WEBSITE', 'Website', 'https://www.theprintedpage-ingram.com/', true, true, 1
FROM public.stores s
WHERE s.slug = 'the-printed-page-ingram'
  AND NOT EXISTS (
    SELECT 1 FROM public.store_channels c WHERE c.store_id = s.id AND c.kind = 'WEBSITE'
  );

INSERT INTO public.store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
SELECT s.id, 'FACEBOOK', 'Facebook', 'https://www.facebook.com/profile.php?id=61575443351931', true, true, 2
FROM public.stores s
WHERE s.slug = 'the-printed-page-ingram'
  AND NOT EXISTS (
    SELECT 1 FROM public.store_channels c WHERE c.store_id = s.id AND c.kind = 'FACEBOOK'
  );

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
