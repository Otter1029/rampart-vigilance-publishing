// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction, type SqlQuery } from "./db";
import { allocateCode, yymm } from "./inventory";
import { normalizeEmail, normalizePhone } from "./contact";
import {
  bucketBalances,
  canRedeem,
  higherTier,
  pointsForSpend,
  resolveRewardTier,
  rewardTierSoldOut,
  tierFromFundraiser,
  tierFromSpend,
  type CreditBucket,
  type LoyaltyTierRule,
} from "./loyalty-math";

export type CustomerRow = {
  id: string;
  store_id: string;
  display_name: string | null;
  email_normalized: string | null;
  phone_e164: string | null;
  loyalty_enrolled: boolean;
  current_tier_id: string | null;
  points_balance: number;
  lifetime_points: number;
  qualifying_spend_cents: number;
  badges: string[];
  square_customer_id: string | null;
  notes: string | null;
};

export async function matchCustomer(
  storeId: string,
  input: { squareCustomerId?: string | null; email?: string | null; phone?: string | null },
  query?: SqlQuery,
): Promise<CustomerRow | null> {
  const run = query ?? ((text, params) => sql(text, params));
  if (input.squareCustomerId) {
    const rows = await run<CustomerRow>(
      `select * from customers where store_id = $1 and square_customer_id = $2 and merged_into_customer_id is null`,
      [storeId, input.squareCustomerId],
    );
    if (rows[0]) return rows[0];
  }
  const email = normalizeEmail(input.email);
  if (email) {
    const rows = await run<CustomerRow>(
      `select * from customers where store_id = $1 and email_normalized = $2 and merged_into_customer_id is null`,
      [storeId, email],
    );
    if (rows[0]) return rows[0];
  }
  const phone = normalizePhone(input.phone);
  if (phone) {
    const rows = await run<CustomerRow>(
      `select * from customers where store_id = $1 and phone_e164 = $2 and merged_into_customer_id is null`,
      [storeId, phone],
    );
    if (rows[0]) return rows[0];
  }
  return null;
}

export async function upsertCustomer(
  storeId: string,
  input: {
    displayName?: string | null;
    email?: string | null;
    phone?: string | null;
    squareCustomerId?: string | null;
    loyaltyEnrolled?: boolean;
  },
): Promise<CustomerRow> {
  const existing = await matchCustomer(storeId, {
    squareCustomerId: input.squareCustomerId,
    email: input.email,
    phone: input.phone,
  });
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  if (existing) {
    const row = await sqlOne<CustomerRow>(
      `update customers set
         display_name = coalesce($3, display_name),
         email_normalized = coalesce($4, email_normalized),
         phone_e164 = coalesce($5, phone_e164),
         square_customer_id = coalesce($6, square_customer_id),
         loyalty_enrolled = loyalty_enrolled or $7,
         loyalty_enrolled_at = case when loyalty_enrolled or $7 then coalesce(loyalty_enrolled_at, now()) else loyalty_enrolled_at end,
         updated_at = now()
       where store_id = $1 and id = $2
       returning *`,
      [storeId, existing.id, input.displayName || null, email, phone, input.squareCustomerId || null, input.loyaltyEnrolled === true],
    );
    if (!row) throw new Error("Could not update the customer.");
    return row;
  }
  const base = await sqlOne<{ id: string }>(
    `select id from loyalty_tiers where store_id = $1 and rank = 1 and is_active = true`,
    [storeId],
  );
  const row = await sqlOne<CustomerRow>(
    `insert into customers (
       store_id, display_name, email_normalized, phone_e164, square_customer_id,
       loyalty_enrolled, loyalty_enrolled_at, current_tier_id
     ) values ($1,$2,$3,$4,$5,$6, case when $6 then now() else null end, $7)
     returning *`,
    [storeId, input.displayName || null, email, phone, input.squareCustomerId || null, input.loyaltyEnrolled !== false, base?.id ?? null],
  );
  if (!row) throw new Error("Could not save the customer.");
  return row;
}

async function loadTiers(storeId: string): Promise<LoyaltyTierRule[]> {
  const rows = await sql<{
    id: string;
    tier_code: string;
    tier_name: string;
    rank: number;
    min_annual_spend_cents: number;
    fundraiser_unlock_cents: number | null;
    earn_multiplier_bps: number;
  }>(`select id, tier_code, tier_name, rank, min_annual_spend_cents, fundraiser_unlock_cents, earn_multiplier_bps
      from loyalty_tiers where store_id = $1 and is_active = true order by rank`, [storeId]);
  return rows.map((row) => ({
    id: row.id,
    tierCode: row.tier_code,
    tierName: row.tier_name,
    rank: row.rank,
    minAnnualSpendCents: row.min_annual_spend_cents,
    fundraiserUnlockCents: row.fundraiser_unlock_cents,
    earnMultiplierBps: row.earn_multiplier_bps,
  }));
}

export async function refreshCustomerTier(storeId: string, customerId: string, actor: string | null): Promise<void> {
  const tiers = await loadTiers(storeId);
  if (!tiers.length) return;
  const points = await sqlOne<{ points_balance: string; qualifying_spend_cents: string }>(
    `select points_balance::text, qualifying_spend_cents::text from loyalty_points_balances where store_id = $1 and customer_id = $2`,
    [storeId, customerId],
  );
  const backed = await sqlOne<{ n: string }>(
    `select coalesce(sum(amount_cents),0)::text as n from fundraiser_contributions
     where store_id = $1 and customer_id = $2 and source <> 'REFUND_REVERSAL'`,
    [storeId, customerId],
  );
  const spendTier = tierFromSpend(tiers, Number(points?.qualifying_spend_cents ?? 0));
  const fundTier = tierFromFundraiser(tiers, Number(backed?.n ?? 0));
  const next = higherTier(spendTier, fundTier);
  const customer = await sqlOne<{ current_tier_id: string | null }>(
    `select current_tier_id from customers where store_id = $1 and id = $2`,
    [storeId, customerId],
  );
  await sql(
    `update customers set
       points_balance = $3,
       lifetime_points = greatest(lifetime_points, $3),
       qualifying_spend_cents = $4,
       current_tier_id = $5,
       updated_at = now()
     where store_id = $1 and id = $2`,
    [storeId, customerId, Number(points?.points_balance ?? 0), Number(points?.qualifying_spend_cents ?? 0), next.id],
  );
  if (customer?.current_tier_id !== next.id) {
    await sql(
      `insert into loyalty_ledger (store_id, customer_id, entry_type, points_delta, tier_after_id, idempotency_key, reason, actor_sub)
       values ($1,$2,'TIER_CHANGE',0,$3,$4,$5,$6)
       on conflict (store_id, idempotency_key) do nothing`,
      [storeId, customerId, next.id, `tier:${customerId}:${next.id}`, `Moved to ${next.tierName}`, actor],
    );
  }
}

export async function creditBalances(storeId: string, customerId: string) {
  const rows = await sql<{ credit_bucket: string; balance_cents: string }>(
    `select credit_bucket, balance_cents::text from store_credit_balances where store_id = $1 and customer_id = $2`,
    [storeId, customerId],
  );
  return bucketBalances(rows.map((row) => ({ credit_bucket: row.credit_bucket, amount_cents: Number(row.balance_cents) })));
}

export async function grantCredit(input: {
  storeId: string;
  customerId: string;
  bucket: CreditBucket;
  entryType: string;
  amountCents: number;
  idempotencyKey: string;
  actor: string;
  note?: string | null;
  buybackId?: string | null;
  contributionId?: string | null;
}): Promise<void> {
  await sql(
    `insert into store_credit_ledger (
       store_id, customer_id, credit_bucket, entry_type, amount_cents, idempotency_key, note, actor_sub,
       buyback_transaction_id, fundraiser_contribution_id
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict (store_id, idempotency_key) do nothing`,
    [
      input.storeId,
      input.customerId,
      input.bucket,
      input.entryType,
      input.amountCents,
      input.idempotencyKey,
      input.note ?? null,
      input.actor,
      input.buybackId ?? null,
      input.contributionId ?? null,
    ],
  );
}

export async function redeemCredit(input: {
  storeId: string;
  customerId: string;
  bucket: CreditBucket;
  amountCents: number;
  idempotencyKey: string;
  actor: string;
  usedBookSubtotalCents?: number;
  squareOrderId?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  return withTransaction(async (query) => {
    const locked = await query<{ id: string }>(
      `select id from customers where store_id = $1 and id = $2 for update`,
      [input.storeId, input.customerId],
    );
    if (!locked[0]) return { ok: false, error: "That customer was not found." };
    const priorRows = await query<{ customer_id: string; credit_bucket: string; amount_cents: number }>(
      `select customer_id, credit_bucket, amount_cents from store_credit_ledger
       where store_id = $1 and idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    const prior = priorRows[0];
    if (prior) {
      if (prior.customer_id !== input.customerId || prior.credit_bucket !== input.bucket || Number(prior.amount_cents) !== -input.amountCents) {
        return { ok: false, error: "That Idempotency-Key was already used for a different redemption." };
      }
      return { ok: true };
    }
    const balanceRows = await query<{ credit_bucket: string; balance_cents: string }>(
      `select credit_bucket, coalesce(sum(amount_cents), 0)::text as balance_cents
       from store_credit_ledger where store_id = $1 and customer_id = $2
       group by credit_bucket`,
      [input.storeId, input.customerId],
    );
    const balances = bucketBalances(balanceRows.map((row) => ({ credit_bucket: row.credit_bucket, amount_cents: Number(row.balance_cents) })));
    const storeRows = await query<{ coffee_bar_live: boolean }>(`select coffee_bar_live from stores where id = $1`, [input.storeId]);
    const allowed = canRedeem({
      bucket: input.bucket,
      amountCents: input.amountCents,
      balanceCents: balances[input.bucket],
      usedBookSubtotalCents: input.usedBookSubtotalCents,
      coffeeBarLive: storeRows[0]?.coffee_bar_live === true,
    });
    if (!allowed.ok) return allowed;
    await query(
      `insert into store_credit_ledger (
         store_id, customer_id, credit_bucket, entry_type, amount_cents, idempotency_key, actor_sub, square_order_id, note
       ) values ($1,$2,$3,'REDEMPTION',$4,$5,$6,$7,$8)
       on conflict (store_id, idempotency_key) do nothing`,
      [input.storeId, input.customerId, input.bucket, -input.amountCents, input.idempotencyKey, input.actor, input.squareOrderId ?? null, "Counter redemption"],
    );
    return { ok: true };
  });
}

export async function postFundraiserContribution(input: {
  storeId: string;
  campaignId: string;
  source: string;
  amountCents: number;
  idempotencyKey: string;
  actor: string;
  customerId?: string | null;
  email?: string | null;
  phone?: string | null;
  displayName?: string | null;
  rewardTierCode?: string | null;
  squareOrderId?: string | null;
  squarePaymentId?: string | null;
}): Promise<
  | { ok: true; contributionId: string; customerId: string | null }
  | { ok: false; status: number; error: string }
> {
  const replay = await sqlOne<{ id: string; customer_id: string | null }>(
    `select id, customer_id from fundraiser_contributions where store_id = $1 and idempotency_key = $2`,
    [input.storeId, input.idempotencyKey],
  );
  if (replay) return { ok: true, contributionId: replay.id, customerId: replay.customer_id };

  let customerId = input.customerId ?? null;
  if (!customerId && (input.email || input.phone)) {
    const customer = await upsertCustomer(input.storeId, {
      displayName: input.displayName,
      email: input.email,
      phone: input.phone,
      loyaltyEnrolled: true,
    });
    customerId = customer.id;
  }
  const resolved = resolveRewardTier(input.amountCents, input.rewardTierCode);
  if (!resolved.ok) return resolved;
  const reward = resolved.tier;
  const tierCode = reward?.code ?? null;
  const recorded = await withTransaction(async (query) => {
    await query(
      `select id from fundraiser_campaigns where store_id = $1 and id = $2 for update`,
      [input.storeId, input.campaignId],
    );
    const existing = await queryOneSafe(query, input.storeId, input.idempotencyKey);
    if (existing) return { kind: "replay" as const, id: existing.id, customerId: existing.customer_id };
    if (reward?.limit != null && input.amountCents > 0) {
      const counted = await query<{ n: string }>(
        `select count(*)::text as n from fundraiser_contributions
         where store_id = $1 and fundraiser_campaign_id = $2 and reward_tier_code = $3 and amount_cents > 0`,
        [input.storeId, input.campaignId, reward.code],
      );
      const availability = rewardTierSoldOut(reward, Number(counted[0]?.n ?? 0));
      if (availability.soldOut) return { kind: "sold" as const, error: availability.error || "That reward tier is sold out." };
    }
    const rows = await query<{ id: string }>(
      `insert into fundraiser_contributions (
         store_id, fundraiser_campaign_id, customer_id, source, amount_cents, reward_tier_code,
         perk_coffee_credit_cents, square_order_id, square_payment_id, idempotency_key
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (store_id, idempotency_key) do nothing
       returning id`,
      [
        input.storeId,
        input.campaignId,
        customerId,
        input.source,
        input.amountCents,
        tierCode,
        reward?.coffeeCreditCents ?? 0,
        input.squareOrderId ?? null,
        input.squarePaymentId ?? null,
        input.idempotencyKey,
      ],
    );
    if (rows[0]) return { kind: "inserted" as const, id: rows[0].id, customerId };
    const again = await queryOneSafe(query, input.storeId, input.idempotencyKey);
    if (!again) throw new Error("Could not record the contribution.");
    return { kind: "replay" as const, id: again.id, customerId: again.customer_id };
  });
  if (recorded.kind === "sold") return { ok: false, status: 409, error: recorded.error };
  const contributionId = recorded.id;
  customerId = recorded.customerId ?? customerId;
  if (recorded.kind === "replay") return { ok: true, contributionId, customerId };
  if (input.source === "PLATFORM_PLEDGE" && input.amountCents > 0) {
    await sql(
      `update fundraiser_campaigns set online_pledges_cents = online_pledges_cents + $3, updated_at = now()
       where store_id = $1 and id = $2`,
      [input.storeId, input.campaignId, input.amountCents],
    );
  }

  if (customerId && input.amountCents > 0 && input.source !== "ROUND_UP") {
    const points = Math.floor(input.amountCents / 100);
    await sql(
      `insert into loyalty_ledger (
         store_id, customer_id, entry_type, points_delta, fundraiser_contribution_id, idempotency_key, reason, actor_sub
       ) values ($1,$2,'FUNDRAISER_UNLOCK',$3,$4,$5,$6,$7)
       on conflict (store_id, idempotency_key) do nothing`,
      [input.storeId, customerId, points, contributionId, `fund:${contributionId}`, "Fundraiser support", input.actor],
    );
    await sql(
      `update customers set badges = (
         select array(select distinct unnest(badges || array['FOUNDING_SUPPORTER']))
       ), loyalty_enrolled = true, loyalty_enrolled_at = coalesce(loyalty_enrolled_at, now()), updated_at = now()
       where store_id = $1 and id = $2`,
      [input.storeId, customerId],
    );
    if ((reward?.coffeeCreditCents ?? 0) > 0) {
      await grantCredit({
        storeId: input.storeId,
        customerId,
        bucket: "COFFEE_PERK",
        entryType: "FUNDRAISER_PERK",
        amountCents: reward?.coffeeCreditCents ?? 0,
        idempotencyKey: `perk:${contributionId}`,
        actor: input.actor,
        note: reward?.label ?? "Fundraiser perk",
        contributionId,
      });
    }
    await refreshCustomerTier(input.storeId, customerId, input.actor);
  }

  if (customerId && input.source === "ROUND_UP" && input.amountCents > 0) {
    await sql(
      `insert into loyalty_ledger (
         store_id, customer_id, entry_type, points_delta, qualifying_spend_cents, fundraiser_contribution_id, idempotency_key, reason, actor_sub
       ) values ($1,$2,'FUNDRAISER_UNLOCK',$3,$4,$5,$6,$7,$8)
       on conflict (store_id, idempotency_key) do nothing`,
      [input.storeId, customerId, Math.floor(input.amountCents / 100), input.amountCents, contributionId, `round:${contributionId}`, "Counter round-up", input.actor],
    );
    await refreshCustomerTier(input.storeId, customerId, input.actor);
  }

  await sql(`select refresh_fundraiser_milestones($1, $2)`, [input.storeId, input.campaignId]);
  return { ok: true, contributionId, customerId };
}

async function queryOneSafe(
  query: SqlQuery,
  storeId: string,
  idempotencyKey: string,
): Promise<{ id: string; customer_id: string | null } | null> {
  const rows = await query<{ id: string; customer_id: string | null }>(
    `select id, customer_id from fundraiser_contributions where store_id = $1 and idempotency_key = $2`,
    [storeId, idempotencyKey],
  );
  return rows[0] ?? null;
}

export async function postSalePoints(input: {
  storeId: string;
  customerId: string;
  netPaidCents: number;
  paymentId: string;
  orderId?: string | null;
  online?: boolean;
}): Promise<void> {
  const customer = await sqlOne<{ current_tier_id: string | null }>(
    `select current_tier_id from customers where store_id = $1 and id = $2`,
    [input.storeId, input.customerId],
  );
  const tier = customer?.current_tier_id
    ? await sqlOne<{ earn_multiplier_bps: number }>(`select earn_multiplier_bps from loyalty_tiers where store_id = $1 and id = $2`, [input.storeId, customer.current_tier_id])
    : null;
  const points = pointsForSpend(input.netPaidCents, tier?.earn_multiplier_bps ?? 10000);
  if (points === 0 && input.netPaidCents === 0) return;
  await sql(
    `insert into loyalty_ledger (
       store_id, customer_id, entry_type, points_delta, qualifying_spend_cents, square_payment_id, square_order_id, idempotency_key, reason
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (store_id, idempotency_key) do nothing`,
    [
      input.storeId,
      input.customerId,
      input.online ? "ONLINE_ORDER" : "SQUARE_SALE",
      points,
      input.netPaidCents,
      input.paymentId,
      input.orderId ?? null,
      `sqpay:${input.paymentId}`,
      "Square sale",
    ],
  );
  await refreshCustomerTier(input.storeId, input.customerId, "square");
}

export async function createInquiry(input: {
  storeId: string;
  channel: string;
  category: string;
  subject: string;
  body: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  preferredContact?: string | null;
  customerId?: string | null;
  wishlistId?: string | null;
  chatSessionId?: string | null;
  idempotencyKey?: string | null;
  status?: string;
  senderType?: string;
}): Promise<{ id: string; inquiry_number: string }> {
  if (input.idempotencyKey) {
    const existing = await sqlOne<{ id: string; inquiry_number: string }>(
      `select id, inquiry_number from inquiries where store_id = $1 and idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    if (existing) return existing;
  }
  return withTransaction(async (query) => {
    const inquiryNumber = await allocateCode(
      input.storeId,
      `inquiry-${yymm()}`,
      (n) => `INQ-${yymm()}-${String(n).padStart(3, "0")}`,
      `select id from inquiries where store_id = $1 and inquiry_number = $2`,
      query,
    );
    const rows = await query<{ id: string; inquiry_number: string }>(
      `insert into inquiries (
         store_id, inquiry_number, channel, category, status, customer_id, contact_name,
         contact_email_normalized, contact_phone_e164, preferred_contact, subject, wishlist_id,
         chat_session_id, idempotency_key
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       returning id, inquiry_number`,
      [
        input.storeId,
        inquiryNumber,
        input.channel,
        input.category,
        input.status ?? "NEW",
        input.customerId ?? null,
        input.contactName ?? null,
        normalizeEmail(input.email),
        normalizePhone(input.phone),
        input.preferredContact ?? null,
        input.subject,
        input.wishlistId ?? null,
        input.chatSessionId ?? null,
        input.idempotencyKey ?? null,
      ],
    );
    const inquiry = rows[0];
    if (!inquiry) throw new Error("Could not open the inquiry.");
    await query(
      `insert into inquiry_messages (store_id, inquiry_id, sender_type, body, delivery_status)
       values ($1,$2,$3,$4,'LOGGED')`,
      [input.storeId, inquiry.id, input.senderType ?? "CUSTOMER", input.body.slice(0, 8000)],
    );
    return inquiry;
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
