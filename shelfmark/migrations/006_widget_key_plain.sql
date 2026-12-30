-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Keep the staff-visible widget embed key beside its hash so seed code no longer
-- reconstructs a predictable public key from shipped constants.

ALTER TABLE public.store_public_keys
  ADD COLUMN IF NOT EXISTS key_plain text;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
