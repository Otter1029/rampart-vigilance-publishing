-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Keep every existing flagship owner. Add Aaron as an active owner only after
-- the flagship already has a member, so an unclaimed store can still be claimed.

CREATE OR REPLACE FUNCTION app_private.ensure_flagship_aaron_owner()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  flagship_id uuid;
  owner_sub text;
  member_count integer;
BEGIN
  SELECT s.id
    INTO flagship_id
    FROM public.stores s
   WHERE s.slug = 'the-printed-page-ingram'
   LIMIT 1;
  IF flagship_id IS NULL THEN
    RETURN;
  END IF;

  SELECT count(*)::integer
    INTO member_count
    FROM public.store_memberships m
   WHERE m.store_id = flagship_id;
  IF coalesce(member_count, 0) = 0 THEN
    RETURN;
  END IF;

  SELECT a.user_sub
    INTO owner_sub
    FROM public.staff_accounts a
   WHERE a.email = 'aaron@rampartvigilancepublishing.com'
   LIMIT 1;

  IF owner_sub IS NULL THEN
    owner_sub := 'staff:aaron-rvp-flagship';
    IF EXISTS (SELECT 1 FROM public.staff_accounts a WHERE a.user_sub = owner_sub) THEN
      owner_sub := 'staff:aaron-rvp-flagship-owner';
    END IF;
    INSERT INTO public.staff_accounts (email, user_sub, display_name, status)
    VALUES ('aaron@rampartvigilancepublishing.com', owner_sub, 'Aaron', 'ACTIVE');
  ELSE
    UPDATE public.staff_accounts
       SET status = 'ACTIVE', updated_at = now()
     WHERE email = 'aaron@rampartvigilancepublishing.com'
       AND status IS DISTINCT FROM 'ACTIVE';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.store_memberships m
     WHERE m.user_sub = owner_sub
       AND m.store_id <> flagship_id
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.store_memberships m
     WHERE m.store_id = flagship_id
       AND m.user_sub = owner_sub
  ) THEN
    UPDATE public.store_memberships
       SET role = 'OWNER',
           access_status = 'ACTIVE',
           updated_at = now()
     WHERE store_id = flagship_id
       AND user_sub = owner_sub
       AND (role IS DISTINCT FROM 'OWNER' OR coalesce(access_status, 'ACTIVE') IS DISTINCT FROM 'ACTIVE');
    RETURN;
  END IF;

  INSERT INTO public.store_memberships (user_sub, store_id, role, display_name, access_status)
  VALUES (owner_sub, flagship_id, 'OWNER', 'Aaron', 'ACTIVE');
END;
$$;

REVOKE ALL ON FUNCTION app_private.ensure_flagship_aaron_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.ensure_flagship_aaron_owner() TO cypressbound_app;

SELECT app_private.ensure_flagship_aaron_owner();
