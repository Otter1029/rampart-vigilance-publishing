-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Tie each wholesale line created from a special order to that special order.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'special_orders_store_id_id_key'
  ) THEN
    ALTER TABLE public.special_orders
      ADD CONSTRAINT special_orders_store_id_id_key UNIQUE (store_id, id);
  END IF;
END $$;

ALTER TABLE public.purchase_order_lines
  ADD COLUMN IF NOT EXISTS special_order_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_lines_special_order_fk'
  ) THEN
    ALTER TABLE public.purchase_order_lines
      ADD CONSTRAINT purchase_order_lines_special_order_fk
      FOREIGN KEY (store_id, special_order_id)
      REFERENCES public.special_orders (store_id, id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_purchase_order_lines_special_order
  ON public.purchase_order_lines (store_id, special_order_id);

-- Backfill only when one special order on that purchase order shares the ISBN.
UPDATE public.purchase_order_lines l
   SET special_order_id = so.id
  FROM public.special_orders so
 WHERE l.special_order_id IS NULL
   AND so.store_id = l.store_id
   AND so.po_id = l.purchase_order_id
   AND so.isbn_13 IS NOT NULL
   AND so.isbn_13 = l.isbn_13
   AND (
     SELECT count(*)
       FROM public.special_orders other
      WHERE other.store_id = l.store_id
        AND other.po_id = l.purchase_order_id
        AND other.isbn_13 = l.isbn_13
   ) = 1;

ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.special_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_orders FORCE ROW LEVEL SECURITY;
