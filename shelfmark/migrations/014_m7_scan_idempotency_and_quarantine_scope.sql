-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Milestone 7 audit fix: tenant-scoped Square webhook quarantine.

ALTER TABLE public.square_webhook_quarantine
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

UPDATE public.square_webhook_quarantine
   SET store_id = mapped_store_id
 WHERE store_id IS NULL
   AND mapped_store_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS square_webhook_quarantine_scope_idx
  ON public.square_webhook_quarantine (store_id, status, received_at DESC);

DROP POLICY IF EXISTS square_webhook_quarantine_staff ON public.square_webhook_quarantine;
CREATE POLICY square_webhook_quarantine_staff ON public.square_webhook_quarantine
  FOR ALL TO cypressbound_app, authenticated
  USING (
    app_private.current_store_id() IS NOT NULL
    AND app_private.has_store_role(app_private.current_store_id(), ARRAY['OWNER', 'CO_OWNER_MANAGER'])
    AND (
      store_id = app_private.current_store_id()
      OR mapped_store_id = app_private.current_store_id()
      OR (
        store_id IS NULL
        AND mapped_store_id IS NULL
        AND EXISTS (
          SELECT 1 FROM public.stores s
           WHERE s.id = app_private.current_store_id()
             AND s.is_flagship = true
        )
      )
    )
  )
  WITH CHECK (
    app_private.current_store_id() IS NOT NULL
    AND app_private.has_store_role(app_private.current_store_id(), ARRAY['OWNER', 'CO_OWNER_MANAGER'])
    AND (
      store_id = app_private.current_store_id()
      OR mapped_store_id = app_private.current_store_id()
      OR (
        store_id IS NULL
        AND mapped_store_id IS NULL
        AND EXISTS (
          SELECT 1 FROM public.stores s
           WHERE s.id = app_private.current_store_id()
             AND s.is_flagship = true
        )
      )
    )
  );

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
