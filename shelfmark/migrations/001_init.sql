-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Shelfmark multi-tenant bookstore schema. Flagship tenant: The Printed Page, Ingram, TX.

CREATE TABLE IF NOT EXISTS stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  display_name text NOT NULL,
  legal_entity_name text NOT NULL,
  square_location_id text UNIQUE,
  square_location_name text NOT NULL DEFAULT 'The Printed Page',
  tax_rate_bps integer NOT NULL DEFAULT 825 CHECK (tax_rate_bps BETWEEN 0 AND 2000),
  address text NOT NULL,
  timezone text NOT NULL DEFAULT 'America/Chicago',
  is_flagship boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stores_one_flagship_idx ON stores (is_flagship) WHERE is_flagship;

CREATE TABLE IF NOT EXISTS store_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_sub text NOT NULL,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('OWNER', 'CO_OWNER_MANAGER', 'CLERK')),
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_sub, store_id)
);

CREATE TABLE IF NOT EXISTS store_settings (
  store_id uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  square_access_token text,
  square_webhook_signature_key text,
  google_books_api_key text,
  square_environment text NOT NULL DEFAULT 'production' CHECK (square_environment IN ('production', 'sandbox')),
  buyback_duplicate_cap integer NOT NULL DEFAULT 2 CHECK (buyback_duplicate_cap > 0),
  sample_cleared boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS store_counters (
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (store_id, name)
);

CREATE TABLE IF NOT EXISTS vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  vendor_code text NOT NULL,
  vendor_name text NOT NULL,
  vendor_type text NOT NULL,
  distributor_channel text NOT NULL DEFAULT 'OTHER',
  account_number text,
  payment_terms text,
  default_backorder_action text NOT NULL DEFAULT 'HOLD',
  backorder_cancel_days integer NOT NULL DEFAULT 30,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, vendor_code),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  item_type text NOT NULL CHECK (item_type IN ('book_new','book_used','coffee_beverage','pastry_bakery','convenience_packaged','merch_gift','supply_back_of_house')),
  sku text NOT NULL,
  isbn_13 text CHECK (isbn_13 IS NULL OR isbn_13 ~ '^(978|979)[0-9]{10}$'),
  isbn_10 text,
  upc text,
  plu text,
  title text NOT NULL,
  subtitle text,
  author text,
  publisher text,
  publication_year integer,
  binding text,
  cover_url text,
  category text,
  condition_grade text CHECK (condition_grade IS NULL OR condition_grade IN ('NEW','LN','VG','G','A','REJECT_DONATE')),
  buyback_category text,
  sticker_tier text NOT NULL DEFAULT 'NONE',
  square_pos_sku text,
  shelf_section text,
  shelf_bin text,
  cost_cents integer CHECK (cost_cents IS NULL OR cost_cents >= 0),
  retail_price_cents integer CHECK (retail_price_cents IS NULL OR retail_price_cents >= 0),
  price_variable boolean NOT NULL DEFAULT false,
  trade_in_cash_cents integer,
  trade_in_credit_cents integer,
  online_eligible boolean NOT NULL DEFAULT false,
  online_channels text[] NOT NULL DEFAULT '{}',
  online_status text NOT NULL DEFAULT 'IN_STORE_ONLY',
  online_sku text,
  online_net_floor_cents integer NOT NULL DEFAULT 800 CHECK (online_net_floor_cents >= 800),
  estimated_online_net_cents integer,
  qty_on_hand integer NOT NULL DEFAULT 0,
  reorder_point integer,
  track_inventory_in_square boolean NOT NULL DEFAULT true,
  tax_rate_bps integer NOT NULL DEFAULT 825,
  metadata_source text,
  default_vendor_id uuid,
  square_item_id text,
  square_variation_id text,
  square_catalog_version bigint,
  square_synced_at timestamptz,
  notes text,
  condition_notes text,
  is_sample boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, sku),
  UNIQUE (store_id, id),
  CONSTRAINT catalog_used_needs_grade CHECK (item_type <> 'book_used' OR condition_grade IS NOT NULL),
  CONSTRAINT catalog_used_not_new CHECK (item_type <> 'book_used' OR condition_grade <> 'NEW'),
  CONSTRAINT catalog_online_floor CHECK (
    NOT online_eligible OR (estimated_online_net_cents IS NOT NULL AND estimated_online_net_cents >= online_net_floor_cents)
  )
);
CREATE INDEX IF NOT EXISTS catalog_items_store_isbn_idx ON catalog_items (store_id, isbn_13);
CREATE INDEX IF NOT EXISTS catalog_items_store_upc_idx ON catalog_items (store_id, upc);
CREATE INDEX IF NOT EXISTS catalog_items_store_sku_idx ON catalog_items (store_id, sku);

CREATE TABLE IF NOT EXISTS customer_wishlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  request_id text NOT NULL,
  request_type text NOT NULL CHECK (request_type IN ('NEW_SPECIAL_ORDER', 'USED_WISH_LIST')),
  customer_name text NOT NULL,
  phone text,
  email text,
  preferred_contact text NOT NULL CHECK (preferred_contact IN ('CALL', 'TEXT', 'EMAIL')),
  title text NOT NULL,
  author text,
  isbn_13 text,
  format_pref text NOT NULL DEFAULT 'ANY',
  max_price_cents integer,
  min_condition text,
  status text NOT NULL DEFAULT 'NEW_REQUEST',
  matched_catalog_item_id uuid,
  date_requested date NOT NULL DEFAULT current_date,
  date_arrived date,
  date_notified date,
  notes text,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, request_id),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS buyback_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  buyback_number text NOT NULL,
  seller_display_name text,
  payout_method text NOT NULL DEFAULT 'STORE_CREDIT',
  cash_approved_by text,
  total_credit_cents integer NOT NULL DEFAULT 0,
  total_cash_cents integer NOT NULL DEFAULT 0,
  accepted_count integer NOT NULL DEFAULT 0,
  rejected_count integer NOT NULL DEFAULT 0,
  handled_by text,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, buyback_number),
  UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS buyback_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  buyback_transaction_id uuid NOT NULL,
  catalog_item_id uuid,
  isbn_13 text,
  title text NOT NULL,
  buyback_category text NOT NULL,
  condition_grade text NOT NULL,
  shelf_price_cents integer,
  credit_rate_bps integer,
  cash_rate_bps integer,
  trade_in_credit_cents integer NOT NULL DEFAULT 0,
  trade_in_cash_cents integer NOT NULL DEFAULT 0,
  on_hand_same_title integer NOT NULL DEFAULT 0,
  duplicate_cap_hit boolean NOT NULL DEFAULT false,
  accepted boolean NOT NULL DEFAULT true,
  reject_reason text,
  wishlist_match_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, buyback_transaction_id) REFERENCES buyback_transactions (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  po_number text NOT NULL,
  vendor_id uuid NOT NULL,
  distributor_channel text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT',
  backorder_action text NOT NULL DEFAULT 'HOLD',
  ship_to_account text,
  order_date date,
  approved_by text,
  approved_at timestamptz,
  est_total_cents integer NOT NULL DEFAULT 0,
  notes text,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, po_number),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, vendor_id) REFERENCES vendors (store_id, id)
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  purchase_order_id uuid NOT NULL,
  line_no integer NOT NULL,
  catalog_item_id uuid,
  isbn_13 text,
  sku text,
  upc text,
  description text NOT NULL,
  qty_ordered integer NOT NULL CHECK (qty_ordered > 0),
  qty_received integer NOT NULL DEFAULT 0,
  unit_list_cents integer,
  discount_code text,
  discount_pct numeric(5,2),
  est_wholesale_cents integer,
  returnable_flag boolean NOT NULL DEFAULT true,
  backorder_action text NOT NULL DEFAULT 'HOLD',
  backorder_since date,
  wishlist_id uuid,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (purchase_order_id, line_no),
  UNIQUE (store_id, id),
  FOREIGN KEY (store_id, purchase_order_id) REFERENCES purchase_orders (store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS receiving_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  purchase_order_line_id uuid,
  catalog_item_id uuid,
  received_at timestamptz NOT NULL DEFAULT now(),
  scanned_code text,
  qty_received integer NOT NULL DEFAULT 0,
  qty_sellable integer NOT NULL DEFAULT 0,
  qty_rejected integer NOT NULL DEFAULT 0,
  issue text NOT NULL DEFAULT 'none',
  invoice_number text,
  notes text,
  is_sample boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS vendor_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  return_number text NOT NULL,
  vendor_id uuid NOT NULL,
  catalog_item_id uuid,
  isbn_13 text,
  reason text NOT NULL,
  copy_type text NOT NULL DEFAULT 'FULL_COPY',
  qty integer NOT NULL CHECK (qty > 0),
  status text NOT NULL DEFAULT 'DRAFT',
  rma_number text,
  expected_credit_cents integer,
  notes text,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, return_number),
  FOREIGN KEY (store_id, vendor_id) REFERENCES vendors (store_id, id),
  CONSTRAINT returns_ship_needs_rma CHECK (status NOT IN ('SHIPPED','CREDIT_PENDING','CREDITED') OR rma_number IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS inventory_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES stores(id),
  catalog_item_id uuid NOT NULL,
  qty_delta integer NOT NULL CHECK (qty_delta <> 0),
  qty_after integer NOT NULL,
  reason text NOT NULL,
  source text NOT NULL DEFAULT 'SHELFMARK_UI',
  ref_table text,
  ref_id uuid,
  actor_sub text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  FOREIGN KEY (store_id, catalog_item_id) REFERENCES catalog_items (store_id, id)
);

CREATE TABLE IF NOT EXISTS square_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid REFERENCES stores(id),
  square_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  square_location_id text,
  catalog_object_id text,
  inventory_state text,
  quantity integer,
  signature_valid boolean NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  process_error text
);

CREATE TABLE IF NOT EXISTS sync_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  kind text NOT NULL,
  status text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id),
  code text NOT NULL,
  title text,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO stores (slug, display_name, legal_entity_name, square_location_name, tax_rate_bps, address, timezone, is_flagship)
SELECT 'the-printed-page-ingram', 'The Printed Page', 'Rampart Vigilance Publishing LLC', 'The Printed Page', 825,
       '610 Highway 39, Unit B, Ingram, TX 78025', 'America/Chicago', true
WHERE NOT EXISTS (SELECT 1 FROM stores WHERE slug = 'the-printed-page-ingram');

INSERT INTO store_settings (store_id)
SELECT id FROM stores WHERE slug = 'the-printed-page-ingram'
ON CONFLICT (store_id) DO NOTHING;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
