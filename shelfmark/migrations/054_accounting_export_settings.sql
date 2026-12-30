-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Additive accounting export settings for US tax rate names and optional tracking.
-- Reverse:
--   ALTER TABLE public.accounting_account_maps
--     DROP COLUMN IF EXISTS tax_rate_name,
--     DROP COLUMN IF EXISTS tracking_name,
--     DROP COLUMN IF EXISTS tracking_option;

ALTER TABLE public.accounting_account_maps
  ADD COLUMN IF NOT EXISTS tax_rate_name text NOT NULL DEFAULT 'Tax Exempt',
  ADD COLUMN IF NOT EXISTS tracking_name text,
  ADD COLUMN IF NOT EXISTS tracking_option text;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
