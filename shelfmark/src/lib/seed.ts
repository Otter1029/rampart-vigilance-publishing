// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOnePrivileged, sqlPrivileged } from "./db";
import { seedMilestone2, seedMilestone2ForFlagship } from "./milestone2-seed";
import { seedFlagshipChannels } from "./channels";
import { seedFlagshipBranding, seedStoreBranding } from "./branding";
import { defaultBuybackRules } from "./buyback-matrix";
import { ensureFlagshipAaronOwner, ensureOwnerStaffAccount } from "./staff-auth";

const FLAGSHIP_ONBOARDING_STEPS = [
  "store_profile",
  "brand_theme",
  "buyback_rules",
  "sample_catalog",
  "launch_checklist",
] as const;

let ready: Promise<void> | null = null;

export function ensureStoreReady(): Promise<void> {
  ready ??= seedIfEmpty().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function seedIfEmpty(): Promise<void> {
  const store = await sqlOnePrivileged<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  if (!store) return;
  await ensureOwnerStaffAccount();
  await ensureFlagshipAaronOwner();
  await sqlPrivileged(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [store.id]);
  await sqlPrivileged(
    `update stores
        set public_email = 'info@theprintedpage-ingram.com'
      where id = $1
        and (public_email is null or public_email = 'aaron@rampartvigilance.com')`,
    [store.id],
  );

  await seedVendors(store.id);
  await seedMilestone2ForFlagship();
  await seedFlagshipChannels(store.id);
  await seedFlagshipBranding(store.id);
  await sqlPrivileged(
    `insert into store_subscriptions (
       store_id, plan_tier, seat_limit, white_label_enabled, custom_domain_enabled, billing_status
     ) values ($1,'PRO',25,true,true,'ACTIVE')
     on conflict (store_id) do update
       set plan_tier = 'PRO',
           seat_limit = 25,
           white_label_enabled = true,
           custom_domain_enabled = true,
           billing_status = 'ACTIVE',
           updated_at = now()`,
    [store.id],
  );
  for (const step of FLAGSHIP_ONBOARDING_STEPS) {
    await sqlPrivileged(
      `insert into store_onboarding_steps (store_id, step_key, completed, completed_by, completed_at)
       values ($1,$2,true,'flagship-seed', now())
       on conflict (store_id, step_key) do nothing`,
      [store.id, step],
    );
  }
  const existingRules = await sqlOnePrivileged<{ n: string }>(`select count(*)::text as n from store_buyback_rules where store_id = $1`, [store.id]);
  if (Number(existingRules?.n ?? 0) === 0) {
    for (const rule of defaultBuybackRules()) {
      await sqlPrivileged(
        `insert into store_buyback_rules (
           store_id, category, grade, list_band_cents, shelf_cents, sticker_label,
           credit_rate_bps, credit_cents, cash_eligible, cash_rate_bps, cash_cents
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict (store_id, category, grade, list_band_cents) do nothing`,
        [store.id, rule.category, rule.grade, rule.listBandCents, rule.shelfCents, rule.stickerLabel, rule.creditRateBps, rule.creditCents, rule.cashEligible, rule.cashRateBps, rule.cashCents],
      );
    }
  }
  const others = await sqlPrivileged<{ id: string; display_name: string; address: string }>(`select id, display_name, address from stores where is_flagship = false`);
  for (const other of others) {
    await seedVendors(other.id);
    await seedMilestone2(other.id, {
      run: async (text, params = []) => {
        await sqlPrivileged(text, params);
      },
      one: (text, params = []) => sqlOnePrivileged(text, params),
    });
    await seedStoreBranding(other.id, other.display_name, other.address, {
      one: (text, params = []) => sqlOnePrivileged(text, params),
      exec: (text, params = []) => sqlPrivileged(text, params),
    });
  }

  const settings = await sqlOnePrivileged<{ sample_cleared: boolean }>(
    `select sample_cleared from store_settings where store_id = $1`,
    [store.id],
  );
  const count = await sqlOnePrivileged<{ n: string }>(`select count(*)::text as n from catalog_items where store_id = $1`, [store.id]);
  await sqlPrivileged(
    `insert into catalog_items (
      store_id, item_type, sku, title, retail_price_cents, qty_on_hand, shelf_section, shelf_bin,
      track_inventory_in_square, metadata_source, is_sample, notes
    ) values ($1,'coffee_beverage','COF-HOUSE-12','House drip coffee',350,0,'COF','COF-01-A',false,'manual',false,'Made-to-order drink. Square does not track this count.')
    on conflict (store_id, sku) do nothing`,
    [store.id],
  );
  if (settings?.sample_cleared || Number(count?.n ?? 0) > 0) return;

  const samples = [
    {
      item_type: "book_new",
      sku: "9781416591061",
      isbn_13: "9781416591061",
      title: "Sample · Empire of the Summer Moon",
      author: "S. C. Gwynne",
      publisher: "Scribner",
      publication_year: 2011,
      binding: "paperback",
      condition_grade: "NEW",
      shelf_section: "NEW-TEXANA",
      shelf_bin: "NEW-TEXANA-01",
      cost_cents: 1139,
      retail_price_cents: 1899,
      qty_on_hand: 2,
      online_eligible: false,
      estimated_online_net_cents: null as number | null,
      category: "Texas History",
    },
    {
      item_type: "book_used",
      sku: "TPP-USD-202612-0001",
      isbn_13: "9780306809422",
      title: "Sample · Lone Star",
      author: "T. R. Fehrenbach",
      publisher: "Da Capo Press",
      publication_year: 2000,
      binding: "paperback",
      condition_grade: "VG",
      shelf_section: "FLOOR-TEXANA",
      shelf_bin: "FLOOR-TEXANA-02",
      cost_cents: 240,
      retail_price_cents: 800,
      qty_on_hand: 1,
      online_eligible: false,
      estimated_online_net_cents: null,
      category: "Texas History",
      buyback_category: "HILL_COUNTRY_TEXAS_HISTORY",
      sticker_tier: "PURPLE_8",
      square_pos_sku: "TPP-USED-PURPLE",
    },
    {
      item_type: "book_used",
      sku: "TPP-AMZ-202612-0001",
      isbn_13: "9780061120084",
      title: "Sample · To Kill a Mockingbird",
      author: "Harper Lee",
      publisher: "Harper Perennial",
      publication_year: 2006,
      binding: "paperback",
      condition_grade: "LN",
      shelf_section: "ONLINE-HOLD",
      shelf_bin: "AMZ-A1",
      cost_cents: 300,
      retail_price_cents: 1800,
      qty_on_hand: 1,
      online_eligible: true,
      estimated_online_net_cents: 1080,
      online_channels: ["AMZ"],
      online_status: "FLAGGED_FOR_DRAFT",
      online_sku: "TPP-AMZ-202612-0001",
      category: "Fiction",
      buyback_category: "CLASSICS_LITERARY",
      sticker_tier: "SPECIAL_OVER_10",
    },
    {
      item_type: "convenience_packaged",
      sku: "DRK-WTR-20",
      upc: "012000001291",
      title: "Sample · Bottled Spring Water",
      retail_price_cents: 199,
      cost_cents: 45,
      qty_on_hand: 18,
      reorder_point: 6,
      shelf_section: "COOLER",
      shelf_bin: "COOLER-A",
      condition_grade: null,
      online_eligible: false,
      estimated_online_net_cents: null,
    },
    {
      item_type: "coffee_beverage",
      sku: "COF-DRIP-12",
      title: "Sample · Drip Coffee",
      retail_price_cents: 350,
      cost_cents: 40,
      qty_on_hand: 0,
      shelf_section: "COF",
      shelf_bin: "COF-01-A",
      condition_grade: null,
      online_eligible: false,
      estimated_online_net_cents: null,
    },
  ];

  for (const item of samples) {
    await sqlPrivileged(
      `insert into catalog_items (
        store_id, item_type, sku, isbn_13, upc, title, author, publisher, publication_year, binding,
        condition_grade, buyback_category, sticker_tier, square_pos_sku, shelf_section, shelf_bin,
        cost_cents, retail_price_cents, qty_on_hand, reorder_point, online_eligible, online_channels,
        online_status, online_sku, estimated_online_net_cents, category, track_inventory_in_square, metadata_source, is_sample, notes
      ) values (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
        $11,$12,$13,$14,$15,$16,
        $17,$18,$19,$20,$21,$22,
        $23,$24,$25,$26,$27,'manual', true, 'Sample data. Clear before the real floor scan.'
      )
      on conflict (store_id, sku) do nothing`,
      [
        store.id,
        item.item_type,
        item.sku,
        item.isbn_13 ?? null,
        item.upc ?? null,
        item.title,
        item.author ?? null,
        item.publisher ?? null,
        item.publication_year ?? null,
        item.binding ?? null,
        item.condition_grade,
        item.buyback_category ?? null,
        item.sticker_tier ?? "NONE",
        item.square_pos_sku ?? null,
        item.shelf_section ?? null,
        item.shelf_bin ?? null,
        item.cost_cents ?? null,
        item.retail_price_cents ?? null,
        item.qty_on_hand,
        item.reorder_point ?? null,
        item.online_eligible,
        item.online_channels ?? [],
        item.online_status ?? "IN_STORE_ONLY",
        item.online_sku ?? null,
        item.estimated_online_net_cents,
        item.category ?? null,
        item.item_type !== "coffee_beverage",
      ],
    );
  }

  await sqlPrivileged(
    `insert into customer_wishlists (
      store_id, request_id, request_type, customer_name, phone, preferred_contact, title, author, isbn_13, status, is_sample, notes
    ) values ($1,'SO-2612-001','USED_WISH_LIST','Sample · Jordan Hale','830-555-0148','TEXT','Lonesome Dove','Larry McMurtry','9780671683900','NEW_REQUEST', true, 'Sample wishlist alert')
    on conflict (store_id, request_id) do nothing`,
    [store.id],
  );

  const ingram = await sqlOnePrivileged<{ id: string }>(
    `select id from vendors where store_id = $1 and vendor_code = 'INGRAM'`,
    [store.id],
  );
  if (ingram) {
    const po = await sqlOnePrivileged<{ id: string }>(
      `insert into purchase_orders (store_id, po_number, vendor_id, distributor_channel, status, ship_to_account, order_date, is_sample, notes)
       values ($1,'ING-20261223',$2,'INGRAM_IPAGE','DRAFT','VERIFY IN PORTAL', current_date, true, 'Sample Ingram PO')
       on conflict (store_id, po_number) do update set notes = excluded.notes
       returning id`,
      [store.id, ingram.id],
    );
    if (po) {
      await sqlPrivileged(
        `insert into purchase_order_lines (
          store_id, purchase_order_id, line_no, isbn_13, description, qty_ordered, unit_list_cents, discount_code, discount_pct, est_wholesale_cents, returnable_flag
        ) values ($1,$2,1,'9780306809422','Sample · Lone Star',1,2600,'REG',40,1560,true)
        on conflict (purchase_order_id, line_no) do nothing`,
        [store.id, po.id],
      );
    }
  }

  await sqlPrivileged(
    `insert into store_counters (store_id, name, value) values
      ($1,'used-202612',1), ($1,'amz-202612',1), ($1,'wishlist-2612',1)
     on conflict do nothing`,
    [store.id],
  );
}

export async function seedVendors(
  storeId: string,
  run: (text: string, params?: unknown[]) => Promise<unknown> = (text, params = []) => sqlPrivileged(text, params),
): Promise<void> {
  const vendors = [
    ["INGRAM", "Ingram Content Group", "book_distributor", "INGRAM_IPAGE", "Prepaid Daily ACH"],
    ["BOOKAZINE", "Bookazine", "book_distributor", "BOOKAZINE", "Net terms after account activation"],
    ["CAFENEA", "Hill Country coffee roaster", "coffee_roaster", "COFFEE_VENDOR", "Due on receipt"],
    ["CASHCARRY", "Cash-and-carry convenience", "cash_and_carry", "CONVENIENCE_VENDOR", "Due on receipt"],
  ] as const;
  for (const [code, name, type, channel, terms] of vendors) {
    await run(
      `insert into vendors (store_id, vendor_code, vendor_name, vendor_type, distributor_channel, payment_terms, is_sample)
       values ($1,$2,$3,$4,$5,$6,false)
       on conflict (store_id, vendor_code) do nothing`,
      [storeId, code, name, type, channel, terms],
    );
  }
}

export async function clearSampleData(storeId: string): Promise<void> {
  await sqlPrivileged(`delete from buyback_lines where store_id = $1 and buyback_transaction_id in (select id from buyback_transactions where store_id = $1 and is_sample)`, [storeId]);
  await sqlPrivileged(`delete from buyback_transactions where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(`delete from receiving_events where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(`delete from vendor_returns where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(
    `delete from purchase_order_lines where store_id = $1 and purchase_order_id in (select id from purchase_orders where store_id = $1 and is_sample)`,
    [storeId],
  );
  await sqlPrivileged(`delete from purchase_orders where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(`delete from customer_wishlists where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(`delete from inventory_ledger where store_id = $1 and catalog_item_id in (select id from catalog_items where store_id = $1 and is_sample)`, [storeId]);
  await sqlPrivileged(`delete from catalog_items where store_id = $1 and is_sample`, [storeId]);
  await sqlPrivileged(`update store_settings set sample_cleared = true, updated_at = now() where store_id = $1`, [storeId]);
}

export async function restoreSampleData(storeId: string): Promise<void> {
  await sqlPrivileged(`update store_settings set sample_cleared = false, updated_at = now() where store_id = $1`, [storeId]);
  const samples = await sqlOnePrivileged<{ n: string }>(
    `select count(*)::text as n from catalog_items where store_id = $1 and is_sample = true`,
    [storeId],
  );
  if (Number(samples?.n ?? 0) > 0) return;
  await sqlPrivileged(
    `insert into catalog_items (
      store_id, item_type, sku, isbn_13, title, author, condition_grade, shelf_section, shelf_bin,
      retail_price_cents, qty_on_hand, metadata_source, is_sample, notes
    ) values
      ($1,'book_new','9781416591061','9781416591061','Sample · Empire of the Summer Moon','S. C. Gwynne','NEW','NEW-TEXANA','NEW-TEXANA-01',1899,2,'manual',true,'Sample data. Clear before the real floor scan.'),
      ($1,'coffee_beverage','COF-DRIP-12',null,'Sample · Drip Coffee',null,null,'COF','COF-01-A',350,0,'manual',true,'Sample data. Clear before the real floor scan.')
    on conflict (store_id, sku) do nothing`,
    [storeId],
  );
  await sqlPrivileged(`update catalog_items set track_inventory_in_square = false where store_id = $1 and sku = 'COF-DRIP-12'`, [storeId]);
}

export async function linkPrintedPageOwner(): Promise<void> {
  await ensureOwnerStaffAccount();
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
