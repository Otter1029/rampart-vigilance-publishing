-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 5 follow-up: require membership on channel and social writes.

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
  END LOOP;
END $$;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
