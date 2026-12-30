-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Additive transfer stock movement: catalog links, snapshots, and cross-store qty updates.
-- Reverse:
--   DROP FUNCTION IF EXISTS app_private.transfer_receive_qty(uuid, uuid, integer, text);
--   DROP FUNCTION IF EXISTS app_private.transfer_adjust_qty(uuid, uuid, integer, text, uuid, text);
--   ALTER TABLE public.inter_store_transfer_items
--     DROP COLUMN IF EXISTS from_catalog_item_id,
--     DROP COLUMN IF EXISTS to_catalog_item_id,
--     DROP COLUMN IF EXISTS retail_price_cents,
--     DROP COLUMN IF EXISTS item_type,
--     DROP COLUMN IF EXISTS sku,
--     DROP COLUMN IF EXISTS shipped_qty;

ALTER TABLE public.inter_store_transfer_items
  ADD COLUMN IF NOT EXISTS from_catalog_item_id uuid,
  ADD COLUMN IF NOT EXISTS to_catalog_item_id uuid,
  ADD COLUMN IF NOT EXISTS retail_price_cents integer,
  ADD COLUMN IF NOT EXISTS item_type text,
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS shipped_qty integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION app_private.transfer_adjust_qty(
  p_store_id uuid,
  p_item_id uuid,
  p_delta integer,
  p_actor text,
  p_transfer_id uuid,
  p_notes text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_after integer;
  v_org uuid;
BEGIN
  IF p_delta = 0 THEN
    SELECT qty_on_hand INTO v_after
      FROM public.catalog_items
     WHERE store_id = p_store_id AND id = p_item_id;
    RETURN v_after;
  END IF;

  SELECT t.organization_id INTO v_org
    FROM public.inter_store_transfers t
   WHERE t.id = p_transfer_id
     AND (t.from_store_id = p_store_id OR t.to_store_id = p_store_id);
  IF v_org IS NULL OR NOT app_private.manages_organization(v_org) THEN
    RAISE EXCEPTION 'TRANSFER_FORBIDDEN';
  END IF;

  UPDATE public.catalog_items
     SET qty_on_hand = qty_on_hand + p_delta,
         updated_at = now()
   WHERE store_id = p_store_id
     AND id = p_item_id
     AND archived_at IS NULL
     AND qty_on_hand + p_delta >= 0
  RETURNING qty_on_hand INTO v_after;

  IF v_after IS NULL THEN
    RAISE EXCEPTION 'TRANSFER_STOCK';
  END IF;

  INSERT INTO public.inventory_ledger (
    store_id, catalog_item_id, qty_delta, qty_after, reason, source, actor_sub, ref_table, ref_id, notes
  ) VALUES (
    p_store_id, p_item_id, p_delta, v_after, 'TRANSFER', 'CYPRESSBOUND_UI', p_actor, 'inter_store_transfers', p_transfer_id, p_notes
  );
  RETURN v_after;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.transfer_receive_qty(
  p_transfer_id uuid,
  p_item_id uuid,
  p_qty integer,
  p_actor text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_transfer public.inter_store_transfers%ROWTYPE;
  v_item public.inter_store_transfer_items%ROWTYPE;
  v_source public.catalog_items%ROWTYPE;
  v_dest_id uuid;
  v_sku text;
  v_after integer;
BEGIN
  IF p_qty < 1 THEN
    RAISE EXCEPTION 'TRANSFER_QTY';
  END IF;

  SELECT * INTO v_transfer FROM public.inter_store_transfers WHERE id = p_transfer_id;
  IF NOT FOUND OR NOT app_private.manages_organization(v_transfer.organization_id) THEN
    RAISE EXCEPTION 'TRANSFER_FORBIDDEN';
  END IF;

  SELECT * INTO v_item
    FROM public.inter_store_transfer_items
   WHERE id = p_item_id AND transfer_id = p_transfer_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRANSFER_ITEM';
  END IF;
  IF v_item.received_qty + p_qty > v_item.qty THEN
    RAISE EXCEPTION 'TRANSFER_OVER_RECEIVE';
  END IF;

  IF v_item.to_catalog_item_id IS NOT NULL THEN
    v_dest_id := v_item.to_catalog_item_id;
  ELSE
    SELECT id INTO v_dest_id
      FROM public.catalog_items
     WHERE store_id = v_transfer.to_store_id
       AND archived_at IS NULL
       AND (
         (v_item.sku IS NOT NULL AND sku = v_item.sku)
         OR (
           v_item.isbn IS NOT NULL
           AND isbn_13 = v_item.isbn
           AND item_type = coalesce(v_item.item_type, item_type)
           AND condition_grade IS NOT DISTINCT FROM v_item.condition_code
         )
       )
     ORDER BY CASE WHEN v_item.sku IS NOT NULL AND sku = v_item.sku THEN 0 ELSE 1 END, created_at
     LIMIT 1;
  END IF;

  IF v_dest_id IS NULL THEN
    IF v_item.from_catalog_item_id IS NOT NULL THEN
      SELECT * INTO v_source
        FROM public.catalog_items
       WHERE id = v_item.from_catalog_item_id
         AND store_id = v_transfer.from_store_id;
    END IF;

    v_sku := coalesce(v_item.sku, v_source.sku, 'XFER-' || substr(replace(p_item_id::text, '-', ''), 1, 12));
    IF EXISTS (
      SELECT 1 FROM public.catalog_items WHERE store_id = v_transfer.to_store_id AND sku = v_sku
    ) THEN
      v_sku := v_sku || '-' || substr(replace(p_transfer_id::text, '-', ''), 1, 6);
    END IF;

    INSERT INTO public.catalog_items (
      store_id, item_type, sku, isbn_13, title, author, publisher, publication_year, binding,
      condition_grade, buyback_category, shelf_section, shelf_bin, cost_cents, retail_price_cents,
      qty_on_hand, metadata_source, is_sample, category
    ) VALUES (
      v_transfer.to_store_id,
      coalesce(v_item.item_type, v_source.item_type, 'book_used'),
      v_sku,
      coalesce(v_item.isbn, v_source.isbn_13),
      coalesce(v_item.title, v_source.title),
      v_source.author,
      v_source.publisher,
      v_source.publication_year,
      v_source.binding,
      coalesce(v_item.condition_code, v_source.condition_grade, CASE WHEN coalesce(v_item.item_type, v_source.item_type, 'book_used') = 'book_used' THEN 'VG' ELSE 'NEW' END),
      v_source.buyback_category,
      v_source.shelf_section,
      v_source.shelf_bin,
      coalesce(v_item.unit_cost_cents, v_source.cost_cents),
      coalesce(v_item.retail_price_cents, v_source.retail_price_cents),
      0,
      'transfer',
      false,
      v_source.category
    )
    RETURNING id INTO v_dest_id;
  ELSE
    UPDATE public.catalog_items
       SET retail_price_cents = coalesce(retail_price_cents, v_item.retail_price_cents),
           cost_cents = coalesce(cost_cents, v_item.unit_cost_cents),
           condition_grade = coalesce(condition_grade, v_item.condition_code),
           updated_at = now()
     WHERE store_id = v_transfer.to_store_id AND id = v_dest_id;
  END IF;

  UPDATE public.catalog_items
     SET qty_on_hand = qty_on_hand + p_qty,
         updated_at = now()
   WHERE store_id = v_transfer.to_store_id AND id = v_dest_id
  RETURNING qty_on_hand INTO v_after;

  INSERT INTO public.inventory_ledger (
    store_id, catalog_item_id, qty_delta, qty_after, reason, source, actor_sub, ref_table, ref_id, notes
  ) VALUES (
    v_transfer.to_store_id, v_dest_id, p_qty, v_after, 'TRANSFER', 'CYPRESSBOUND_UI', p_actor,
    'inter_store_transfers', p_transfer_id, 'Transfer receive'
  );

  UPDATE public.inter_store_transfer_items
     SET received_qty = received_qty + p_qty,
         to_catalog_item_id = v_dest_id
   WHERE id = p_item_id;

  RETURN v_dest_id;
END;
$$;

GRANT EXECUTE ON FUNCTION app_private.transfer_adjust_qty(uuid, uuid, integer, text, uuid, text) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION app_private.transfer_receive_qty(uuid, uuid, integer, text) TO cypressbound_app, authenticated;
-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
