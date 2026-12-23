-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Swap the seeded Tenant #1 public store email to the Printed Page inbox.

UPDATE public.stores
   SET public_email = 'info@theprintedpage-ingram.com'
 WHERE slug = 'the-printed-page-ingram'
   AND (public_email IS NULL OR public_email = 'aaron@rampartvigilance.com');

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
