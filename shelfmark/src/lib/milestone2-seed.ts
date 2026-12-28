// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomBytes } from "node:crypto";
import { BRAND } from "./brand";
import { sql, sqlOne, sqlOnePrivileged, sqlPrivileged } from "./db";
import { hashPublicKey } from "./contact";
import { decryptSecret, encryptSecret } from "./secrets";

export function generateWidgetPublicKey(): string {
  return `wk_pub_${randomBytes(24).toString("base64url")}`;
}

type SeedDb = {
  run: (text: string, params?: unknown[]) => Promise<void>;
  one: <T>(text: string, params?: unknown[]) => Promise<T | null>;
};

const appDb: SeedDb = {
  run: async (text, params = []) => {
    await sql(text, params);
  },
  one: (text, params = []) => sqlOne(text, params),
};

const seedDb: SeedDb = {
  run: async (text, params = []) => {
    await sqlPrivileged(text, params);
  },
  one: (text, params = []) => sqlOnePrivileged(text, params),
};

const TIERS = [
  ["PAGE_TURNER", "Page Turner", 1, 0, null, 10000, 7, false, "Digital receipt lookup, wish-list alerts, 7-day holds"],
  ["CHAPTER_REGULAR", "Chapter Regular", 2, 15000, 5000, 12500, 7, true, "Early RSVP to author talks and book clubs"],
  ["FIRST_EDITION", "First Edition", 3, 50000, 10000, 15000, 10, true, "10-day hold window"],
  ["FOUNDING_PATRON", "Founding Patron", 4, 100000, 25000, 20000, 10, true, "Priority arrival alerts and Founding Patron badge"],
] as const;

const MILESTONES = [
  ["PLUMBING", "Espresso bar plumbing and power", 250000, 1],
  ["COLD_CASE", "Cold case and local pastry counter", 500000, 2],
  ["OPENING", "Full coffee and convenience opening", 1000000, 3],
  ["LAUNCH", "Community launch day", 1700000, 4],
] as const;

export async function seedMilestone2(storeId: string, db: SeedDb = appDb): Promise<string> {
  const store = await db.one<{ id: string; is_flagship: boolean }>(
    `select id, is_flagship from stores where id = $1`,
    [storeId],
  );
  if (!store) return "";
  await db.run(`update inventory_ledger set source = $1 where source = 'APP_UI'`, [BRAND.uiSource]);

  for (const [code, name, rank, spend, unlock, multiplier, holdDays, early, perk] of TIERS) {
    await db.run(
      `insert into loyalty_tiers (
         store_id, tier_code, tier_name, rank, min_annual_spend_cents, fundraiser_unlock_cents,
         earn_multiplier_bps, free_hold_days, early_access, perks_json, badge_code
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
       on conflict (store_id, tier_code) do nothing`,
      [storeId, code, name, rank, spend, unlock, multiplier, holdDays, early, JSON.stringify({ summary: perk }), code],
    );
  }

  const campaign = store.is_flagship
    ? await db.one<{ id: string }>(
      `insert into fundraiser_campaigns (
         store_id, campaign_code, title, platform, goal_cents, round_up_enabled, round_up_increment_cents, status
       ) values ($1, 'COFFEE_BUILD_OUT', 'Coffee & Convenience Build-Out', 'INDIEGOGO', 1700000, true, 100, 'ACTIVE')
       on conflict (store_id, campaign_code) do update set title = excluded.title
       returning id`,
      [storeId],
    )
    : null;
  if (campaign) {
    for (const [code, title, threshold, order] of MILESTONES) {
      await db.run(
        `insert into fundraiser_milestones (store_id, fundraiser_campaign_id, milestone_code, title, threshold_cents, sort_order)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (store_id, fundraiser_campaign_id, milestone_code) do nothing`,
        [storeId, campaign.id, code, title, threshold, order],
      );
    }
    await db.run(
      `update fundraiser_campaigns c
          set online_pledges_cents = greatest(
            c.online_pledges_cents,
            coalesce((
              select sum(fc.amount_cents)::int
              from fundraiser_contributions fc
              where fc.store_id = c.store_id
                and fc.fundraiser_campaign_id = c.id
                and fc.source = 'PLATFORM_PLEDGE'
                and fc.amount_cents > 0
            ), 0)
          ),
          updated_at = now()
        where c.store_id = $1 and c.id = $2`,
      [storeId, campaign.id],
    );
    await db.run(`select refresh_fundraiser_milestones($1, $2)`, [storeId, campaign.id]);
  }

  const localOrigins = process.env.NODE_ENV === "production" ? [] : ["http://localhost:43123", "http://127.0.0.1:43123"];
  const publicOrigin = process.env.CYPRESSBOUND_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  const firstPartyOrigins = [
    "https://cypressbound.apps.grok.bot",
    "https://cypressbound.com",
    "https://www.cypressbound.com",
  ];
  const origins = store.is_flagship
    ? [...localOrigins, "https://www.theprintedpage-ingram.com", ...firstPartyOrigins, ...(publicOrigin ? [publicOrigin] : [])]
    : [...localOrigins, ...firstPartyOrigins, ...(publicOrigin ? [publicOrigin] : [])];
  const existing = await db.one<{ id: string; key_plain: string | null }>(
    `select id, key_plain from store_public_keys
      where store_id = $1 and is_active = true and revoked_at is null
      order by created_at desc limit 1`,
    [storeId],
  );
  if (existing?.key_plain) {
    const plain = existing.key_plain.startsWith("enc:v1:") ? decryptSecret(existing.key_plain) : existing.key_plain;
    if (!plain) return "";
    await db.run(
      `update store_public_keys
          set key_plain = $3,
              allowed_origins = (
            select coalesce(array_agg(distinct value), '{}')
              from unnest(allowed_origins || $2::text[]) as value
             where $4::boolean = false or (value not like 'http://localhost%' and value not like 'http://127.0.0.1%')
          )
        where id = $1`,
      [existing.id, origins, encryptSecret(plain), process.env.NODE_ENV === "production"],
    );
    return plain;
  }
  if (existing) {
    await db.run(
      `update store_public_keys set is_active = false, revoked_at = now() where id = $1`,
      [existing.id],
    );
  }
  const publicKey = generateWidgetPublicKey();
  await db.run(
    `insert into store_public_keys (store_id, key_prefix, key_hash, key_plain, allowed_origins)
     values ($1, $2, $3, $4, $5)
     on conflict (key_hash) do nothing`,
    [storeId, publicKey.slice(0, 12), hashPublicKey(publicKey), encryptSecret(publicKey), origins],
  );
  return publicKey;
}

export async function seedMilestone2ForFlagship(): Promise<void> {
  const store = await sqlOnePrivileged<{ id: string; slug: string }>(`select id, slug from stores where is_flagship = true`);
  if (!store) return;
  await seedMilestone2(store.id, seedDb);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
