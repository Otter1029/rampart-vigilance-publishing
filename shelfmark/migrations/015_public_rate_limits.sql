-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Shared public rate-limit counters so limits survive process restarts.

CREATE TABLE IF NOT EXISTS public.public_rate_limits (
  bucket_key text PRIMARY KEY,
  hit_count integer NOT NULL CHECK (hit_count >= 0),
  window_started_at timestamptz NOT NULL
);

ALTER TABLE public.public_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_rate_limits FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_rate_limits_server ON public.public_rate_limits;
CREATE POLICY public_rate_limits_server ON public.public_rate_limits
  FOR ALL
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_rate_limits TO cypressbound_app, authenticated;
REVOKE ALL ON public.public_rate_limits FROM anon;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
