-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Self-serve store setup: address parts, weekly hours, and saved progress.

ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS street_address text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS unit text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS region text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS postal_code text;
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS hours_json jsonb;

CREATE TABLE IF NOT EXISTS public.store_setup_progress (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  current_step integer NOT NULL DEFAULT 2 CHECK (current_step BETWEEN 1 AND 7),
  completed_steps integer[] NOT NULL DEFAULT '{}',
  saved_for_later boolean NOT NULL DEFAULT false,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.store_setup_progress (store_id, current_step, completed_steps, finished_at)
SELECT s.id, 7, ARRAY[1,2,3,4,5,6,7], now()
  FROM public.stores s
 WHERE NOT EXISTS (
   SELECT 1 FROM public.store_setup_progress p WHERE p.store_id = s.id
 );

ALTER TABLE public.store_setup_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_setup_progress FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS store_setup_progress_read ON public.store_setup_progress;
DROP POLICY IF EXISTS store_setup_progress_write ON public.store_setup_progress;
CREATE POLICY store_setup_progress_read ON public.store_setup_progress
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND (
      app_private.current_sub() IS NULL
      OR app_private.is_store_member(store_id)
    )
  );
CREATE POLICY store_setup_progress_write ON public.store_setup_progress
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER'])
  );
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_setup_progress TO cypressbound_app, authenticated;
