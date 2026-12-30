-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Resolve a Stripe Connect payment's store under FORCE RLS without a tenant GUC.

CREATE OR REPLACE FUNCTION app_private.stripe_connect_payment_target(p_provider_payment_id text)
RETURNS TABLE (
  store_id uuid,
  member_sub text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p.store_id, m.user_sub
    FROM public.payment_transactions p
    JOIN public.store_memberships m ON m.store_id = p.store_id
   WHERE p.provider = 'STRIPE_CONNECT'
     AND p.provider_payment_id = p_provider_payment_id
     AND m.role IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK')
   ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'CO_OWNER_MANAGER' THEN 1 ELSE 2 END
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.stripe_connect_payment_target(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.stripe_connect_payment_target(text) TO cypressbound_app, authenticated;
