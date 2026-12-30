-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- In-app bug reports and support tickets, isolated per store.

CREATE TABLE IF NOT EXISTS public.support_ticket_counters (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  last_number integer NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  ticket_seq integer NOT NULL CHECK (ticket_seq > 0),
  ticket_number text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 8000),
  severity text NOT NULL CHECK (severity IN ('BLOCKER', 'MAJOR', 'MINOR')),
  area text NOT NULL DEFAULT 'Something Else',
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'TRIAGED', 'FIXED', 'VERIFIED')),
  triage_notes text,
  support_team_tag text CHECK (support_team_tag IS NULL OR support_team_tag IN ('T1', 'T2', 'T3')),
  attachment_name text,
  attachment_mime text,
  attachment_data text,
  context_store_name text,
  context_route text,
  context_role text,
  context_viewport text,
  context_app_version text,
  context_offline_queue integer NOT NULL DEFAULT 0 CHECK (context_offline_queue >= 0),
  created_by_sub text NOT NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, ticket_seq),
  UNIQUE (store_id, ticket_number)
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_store_created
  ON public.support_tickets (store_id, created_at DESC);

ALTER TABLE public.support_ticket_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_counters FORCE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_ticket_counters_read ON public.support_ticket_counters;
CREATE POLICY support_ticket_counters_read ON public.support_ticket_counters
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS support_ticket_counters_write ON public.support_ticket_counters;
CREATE POLICY support_ticket_counters_write ON public.support_ticket_counters
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

DROP POLICY IF EXISTS support_tickets_read ON public.support_tickets;
CREATE POLICY support_tickets_read ON public.support_tickets
  FOR SELECT TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.is_store_member(store_id)
  );

DROP POLICY IF EXISTS support_tickets_write ON public.support_tickets;
CREATE POLICY support_tickets_write ON public.support_tickets
  FOR ALL TO cypressbound_app, authenticated
  USING (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  )
  WITH CHECK (
    store_id = app_private.current_store_id()
    AND app_private.has_store_role(store_id, ARRAY['OWNER', 'CO_OWNER_MANAGER', 'CLERK'])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_ticket_counters TO cypressbound_app, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_tickets TO cypressbound_app, authenticated;
REVOKE ALL ON public.support_ticket_counters FROM anon;
REVOKE ALL ON public.support_tickets FROM anon;
