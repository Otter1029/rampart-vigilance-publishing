// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { defaultBuybackRules, MATRIX_ROW_COUNT } from "./buyback-matrix";
import { seedStoreBranding } from "./branding";
import { withTransaction, type SqlQuery } from "./db";
import { PLAN_DEFAULTS } from "./entitlements";
import { seedMilestone2 } from "./milestone2-seed";
import { seedVendors } from "./seed";
import { runWithTenant } from "./tenant-context";
import { lockMembershipEmail } from "./membership-gate";
import { PILOT_NO_SIGNUPS, PILOT_OTHER_STORE, singleStorePilotOn } from "./pilot";

export const ONBOARDING_STEPS = [
  "store_profile",
  "brand_theme",
  "buyback_rules",
  "sample_catalog",
  "launch_checklist",
] as const;

export type ProvisionInput = {
  userSub: string;
  displayName: string;
  slug: string;
  address: string;
  legalEntityName?: string;
  tagline?: string | null;
  primaryHex?: string;
  accentHex?: string;
  surfaceHex?: string;
  inkHex?: string;
  sampleCatalog?: boolean;
  buybackPreset?: string;
};

export type ProvisionResult = {
  store: { id: string; slug: string; display_name: string };
  publicKey: string;
  buybackRules: number;
  planTier: "TRIAL";
};

function queryAdapter(query: SqlQuery) {
  return {
    run: async (text: string, params: unknown[] = []) => {
      await query(text, params);
    },
    one: async <T>(text: string, params: unknown[] = []) => {
      const rows = await query<T>(text, params);
      return rows[0] ?? null;
    },
  };
}

export async function provisionNewStore(input: ProvisionInput): Promise<ProvisionResult> {
  if (singleStorePilotOn()) throw new Error(PILOT_NO_SIGNUPS);
  const storeId = randomUUID();
  return runWithTenant({ userSub: input.userSub, storeId }, async () => {
    return withTransaction(async (query) => {
    const db = queryAdapter(query);
    const store = await db.one<{ id: string; slug: string; display_name: string }>(
      `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
       values ($1,$2,$3,$4,$5,825,'America/Chicago', false, $3)
       returning id, slug, display_name`,
      [storeId, input.slug, input.displayName, input.legalEntityName || input.displayName, input.address],
    );
    if (!store) throw new Error("Could not create the store.");
    await db.run(`insert into store_settings (store_id, sample_cleared) values ($1, $2)`, [store.id, input.sampleCatalog === false]);
    await lockMembershipEmail(input.userSub);
    const membership = await db.one<{ result: string }>(
      `select app_private.staff_insert_store_membership($1, $2::uuid, 'OWNER', $3, 'ACTIVE', $4) as result`,
      [input.userSub, store.id, input.displayName, singleStorePilotOn()],
    );
    if (membership?.result === "pilot_blocked") throw new Error(PILOT_OTHER_STORE);
    if (membership?.result !== "ok") throw new Error("Could not add the store owner.");
    await seedVendors(store.id, db.run);
    const publicKey = await seedMilestone2(store.id, db);
    await seedStoreBranding(store.id, input.displayName, input.address, { one: db.one, exec: db.run }, {
      tagline: input.tagline ?? null,
      primary_hex: input.primaryHex,
      accent_hex: input.accentHex,
      surface_hex: input.surfaceHex,
      ink_hex: input.inkHex,
    });
    const trial = PLAN_DEFAULTS.TRIAL;
    await db.run(
      `insert into store_subscriptions (
         store_id, plan_tier, seat_limit, white_label_enabled, custom_domain_enabled,
         billing_status, trial_ends_at, current_period_end
       ) values ($1,'TRIAL',$2,$3,$4,'TRIALING', now() + interval '14 days', now() + interval '14 days')`,
      [store.id, trial.seatLimit, trial.whiteLabelEnabled, trial.customDomainEnabled],
    );
    for (const step of ONBOARDING_STEPS) {
      await db.run(
        `insert into store_onboarding_steps (store_id, step_key, completed, completed_by, completed_at)
         values ($1,$2,true,$3, now())
         on conflict (store_id, step_key) do nothing`,
        [store.id, step, input.userSub],
      );
    }
    const rules = defaultBuybackRules();
    for (const rule of rules) {
      await db.run(
        `insert into store_buyback_rules (
           store_id, category, grade, list_band_cents, shelf_cents, sticker_label,
           credit_rate_bps, credit_cents, cash_eligible, cash_rate_bps, cash_cents
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict (store_id, category, grade, list_band_cents) do nothing`,
        [
          store.id,
          rule.category,
          rule.grade,
          rule.listBandCents,
          rule.shelfCents,
          rule.stickerLabel,
          rule.creditRateBps,
          rule.creditCents,
          rule.cashEligible,
          rule.cashRateBps,
          rule.cashCents,
        ],
      );
    }
    if (input.sampleCatalog !== false) {
      await db.run(
        `insert into catalog_items (
          store_id, item_type, sku, isbn_13, title, author, condition_grade, shelf_section, shelf_bin,
          retail_price_cents, qty_on_hand, metadata_source, is_sample, notes
        ) values
          ($1,'book_new','9781416591061','9781416591061','Sample · Empire of the Summer Moon','S. C. Gwynne','NEW','NEW-TEXANA','NEW-TEXANA-01',1899,2,'manual',true,'Sample data. Clear before the real floor scan.'),
          ($1,'coffee_beverage','COF-DRIP-12',null,'Sample · Drip Coffee',null,null,'COF','COF-01-A',350,0,'manual',true,'Sample data. Clear before the real floor scan.')
        on conflict (store_id, sku) do nothing`,
        [store.id],
      );
    }
    return {
      store,
      publicKey,
      buybackRules: MATRIX_ROW_COUNT,
      planTier: "TRIAL" as const,
    };
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
