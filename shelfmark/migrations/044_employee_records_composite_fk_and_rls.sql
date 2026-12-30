-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Keep employee records on the same store as the membership, and tighten membership reads.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'store_memberships_id_store_key'
       AND conrelid = 'public.store_memberships'::regclass
  ) THEN
    ALTER TABLE public.store_memberships
      ADD CONSTRAINT store_memberships_id_store_key UNIQUE (id, store_id);
  END IF;
END $$;

ALTER TABLE public.employee_records
  DROP CONSTRAINT IF EXISTS employee_records_membership_id_fkey;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'employee_records_membership_store_fkey'
       AND conrelid = 'public.employee_records'::regclass
  ) THEN
    ALTER TABLE public.employee_records
      ADD CONSTRAINT employee_records_membership_store_fkey
      FOREIGN KEY (membership_id, store_id)
      REFERENCES public.store_memberships (id, store_id)
      ON DELETE CASCADE;
  END IF;
END $$;

DROP POLICY IF EXISTS store_memberships_self ON public.store_memberships;
CREATE POLICY store_memberships_self ON public.store_memberships
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    (user_sub = app_private.current_user_sub() OR store_id = app_private.current_store_id())
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS store_memberships_tenant ON public.store_memberships;
CREATE POLICY store_memberships_tenant ON public.store_memberships
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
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

  DELETE FROM public.staff_invites WHERE store_id = p_store_id;
END;
$$;

REVOKE ALL ON FUNCTION app_private.close_store_staff_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.close_store_staff_access(uuid) TO cypressbound_app, authenticated;

ALTER TABLE public.employee_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_memberships FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  table_name text;
BEGIN
  FOR table_name IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;
