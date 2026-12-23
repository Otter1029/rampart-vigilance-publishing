-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Release gate M2: in-store thermometer sources, persisted chat turns.

CREATE OR REPLACE VIEW public.fundraiser_campaign_progress
WITH (security_invoker = true) AS
SELECT c.store_id,
       c.id AS fundraiser_campaign_id,
       c.campaign_code,
       c.goal_cents,
       c.online_pledges_cents,
       COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source IN ('ROUND_UP', 'IN_STORE_PRESALE')), 0)::bigint AS in_store_raised_cents,
       c.online_pledges_cents
         + COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source IN ('ROUND_UP', 'IN_STORE_PRESALE')), 0)::bigint AS combined_raised_cents,
       COALESCE(SUM(fc.amount_cents) FILTER (WHERE fc.source = 'MANUAL'), 0)::bigint AS manual_raised_cents
FROM public.fundraiser_campaigns c
LEFT JOIN public.fundraiser_contributions fc
  ON fc.store_id = c.store_id AND fc.fundraiser_campaign_id = c.id
GROUP BY c.store_id, c.id, c.campaign_code, c.goal_cents, c.online_pledges_cents;

GRANT SELECT ON public.fundraiser_campaign_progress TO authenticated;

CREATE TABLE IF NOT EXISTS public.chat_turns (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  session_id  uuid NOT NULL,
  speaker     text NOT NULL CHECK (speaker IN ('CUSTOMER', 'BOT')),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_turns_session_idx
  ON public.chat_turns (store_id, session_id, created_at);

ALTER TABLE public.chat_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_turns FROM anon;
GRANT SELECT, INSERT ON public.chat_turns TO authenticated;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
