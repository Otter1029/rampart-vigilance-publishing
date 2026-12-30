-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Online list price and listing images, separate from the in-store shelf price.

ALTER TABLE catalog_items ADD COLUMN IF NOT EXISTS online_list_price_cents integer;
ALTER TABLE catalog_items ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}';

ALTER TABLE stores ADD COLUMN IF NOT EXISTS square_tax_name text NOT NULL DEFAULT 'Sales Tax';

UPDATE catalog_items
SET online_list_price_cents = retail_price_cents
WHERE online_list_price_cents IS NULL
  AND online_eligible = true
  AND retail_price_cents IS NOT NULL;

UPDATE catalog_items
SET image_urls = ARRAY[cover_url]
WHERE cover_url IS NOT NULL
  AND cover_url <> ''
  AND cardinality(image_urls) = 0;

CREATE UNIQUE INDEX IF NOT EXISTS catalog_items_store_online_sku_idx
  ON catalog_items (store_id, online_sku)
  WHERE online_sku IS NOT NULL;

ALTER TABLE catalog_items DROP CONSTRAINT IF EXISTS catalog_online_list_price_nonneg;
ALTER TABLE catalog_items ADD CONSTRAINT catalog_online_list_price_nonneg
  CHECK (online_list_price_cents IS NULL OR online_list_price_cents >= 0);

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
