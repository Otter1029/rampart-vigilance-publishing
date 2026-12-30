-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Staff email-and-password accounts, sessions, and one-time reset links.
-- Purchase-order lines stay readable for a store member even before store context is set.

CREATE TABLE IF NOT EXISTS public.staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  user_sub text NOT NULL,
  display_name text,
  password_hash text,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  password_set_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_accounts_email_key UNIQUE (email),
  CONSTRAINT staff_accounts_user_sub_key UNIQUE (user_sub)
);

CREATE TABLE IF NOT EXISTS public.staff_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.staff_accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.staff_accounts(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('RESET', 'INVITE')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.staff_accounts(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('CO_OWNER_MANAGER', 'CLERK')),
  invited_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, account_id)
);

CREATE TABLE IF NOT EXISTS public.staff_mail_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_sessions_account ON public.staff_sessions (account_id);
CREATE INDEX IF NOT EXISTS idx_staff_auth_tokens_account ON public.staff_auth_tokens (account_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_store ON public.staff_invites (store_id, account_id);

ALTER TABLE public.staff_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_auth_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_invites FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_mail_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_mail_outbox FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS staff_accounts_server ON public.staff_accounts;
CREATE POLICY staff_accounts_server ON public.staff_accounts
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS staff_sessions_server ON public.staff_sessions;
CREATE POLICY staff_sessions_server ON public.staff_sessions
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS staff_auth_tokens_server ON public.staff_auth_tokens;
CREATE POLICY staff_auth_tokens_server ON public.staff_auth_tokens
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS staff_invites_tenant ON public.staff_invites;
CREATE POLICY staff_invites_tenant ON public.staff_invites
  FOR ALL
  USING (
    store_id = app_private.current_store_id()
    OR app_private.is_store_member(store_id)
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    OR app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER'])
  );

DROP POLICY IF EXISTS staff_mail_outbox_server ON public.staff_mail_outbox;
CREATE POLICY staff_mail_outbox_server ON public.staff_mail_outbox
  FOR ALL USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_accounts TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_sessions TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_auth_tokens TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_invites TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_mail_outbox TO cypressbound_app, authenticated;
REVOKE ALL ON public.staff_accounts FROM anon;
REVOKE ALL ON public.staff_sessions FROM anon;
REVOKE ALL ON public.staff_auth_tokens FROM anon;
REVOKE ALL ON public.staff_invites FROM anon;
REVOKE ALL ON public.staff_mail_outbox FROM anon;

DROP POLICY IF EXISTS purchase_order_lines_tenant ON public.purchase_order_lines;
CREATE POLICY purchase_order_lines_tenant ON public.purchase_order_lines
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.is_store_member(store_id)
    AND (
      app_private.current_store_id() IS NULL
      OR store_id = app_private.current_store_id()
    )
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_lines FORCE ROW LEVEL SECURITY;

-- Map the Printed Page owner membership to a staff account that still needs a password.
INSERT INTO public.staff_accounts (email, user_sub, display_name, status)
SELECT 'thursday7854@aol.com', m.user_sub, coalesce(m.display_name, 'Store owner'), 'ACTIVE'
  FROM public.store_memberships m
  JOIN public.stores s ON s.id = m.store_id
 WHERE s.is_flagship = true
   AND m.role = 'OWNER'
   AND NOT EXISTS (
     SELECT 1 FROM public.staff_accounts a
      WHERE a.user_sub = m.user_sub OR a.email = 'thursday7854@aol.com'
   )
 ORDER BY m.created_at
 LIMIT 1;
