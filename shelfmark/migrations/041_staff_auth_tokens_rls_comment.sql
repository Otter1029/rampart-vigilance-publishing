-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- staff_auth_tokens is intentionally deny-by-default.
-- FORCE ROW LEVEL SECURITY stays on, and cypressbound_app has no direct table grants.
-- Tokens are issued, checked, and revoked only through SECURITY DEFINER functions.

COMMENT ON TABLE public.staff_auth_tokens IS
  'Deny-by-default FORCE RLS. The app role has no direct grants. Token issue and redeem stay in app_private functions.';
