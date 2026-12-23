// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export type LoyaltyTierRule = {
  id: string;
  tierCode: string;
  tierName: string;
  rank: number;
  minAnnualSpendCents: number;
  fundraiserUnlockCents: number | null;
  earnMultiplierBps: number;
};

export type RewardTier = {
  code: string;
  amountCents: number;
  label: string;
  coffeeCreditCents: number;
  limit: number | null;
};

export const FLAGSHIP_REWARD_TIERS: RewardTier[] = [
  { code: "THANK_YOU", amountCents: 1000, label: "Thank You", coffeeCreditCents: 0, limit: null },
  { code: "STICKER", amountCents: 2500, label: "Sticker Supporter", coffeeCreditCents: 0, limit: null },
  { code: "FOUNDING_COFFEE_CARD", amountCents: 3000, label: "Founding Coffee Card", coffeeCreditCents: 3000, limit: null },
  { code: "MUG_COFFEE", amountCents: 5000, label: "Mug + Coffee", coffeeCreditCents: 1500, limit: null },
  { code: "MUG_CLUB", amountCents: 7500, label: "Mug Club Founder", coffeeCreditCents: 2500, limit: 40 },
  { code: "MUG_CLUB_CREDIT", amountCents: 10000, label: "Mug Club + Credit", coffeeCreditCents: 5000, limit: 30 },
  { code: "NAME_A_DRINK", amountCents: 25000, label: "Name a Drink", coffeeCreditCents: 7500, limit: 10 },
  { code: "COFFEE_BAR_SPONSOR", amountCents: 50000, label: "Coffee Bar Sponsor", coffeeCreditCents: 10000, limit: 5 },
];

export function pointsForSpend(netPaidCents: number, earnMultiplierBps: number): number {
  const dollars = Math.floor(Math.max(0, netPaidCents) / 100);
  return Math.floor((dollars * earnMultiplierBps) / 10000);
}

export function rewardTierForAmount(amountCents: number, tiers: RewardTier[] = FLAGSHIP_REWARD_TIERS): RewardTier | null {
  const eligible = tiers.filter((tier) => amountCents >= tier.amountCents).sort((a, b) => b.amountCents - a.amountCents);
  return eligible[0] ?? null;
}

export function resolveRewardTier(
  amountCents: number,
  requestedCode?: string | null,
  tiers: RewardTier[] = FLAGSHIP_REWARD_TIERS,
): { ok: true; tier: RewardTier | null } | { ok: false; status: 400; error: string } {
  const earned = rewardTierForAmount(amountCents, tiers);
  const code = requestedCode?.trim() || "";
  if (!code) return { ok: true, tier: earned };
  const requested = tiers.find((tier) => tier.code === code) ?? null;
  if (!requested) return { ok: false, status: 400, error: "That reward tier is not available." };
  if (amountCents < requested.amountCents) {
    return { ok: false, status: 400, error: "That reward tier does not match the pledge amount." };
  }
  return { ok: true, tier: requested };
}

export function rewardTierSoldOut(tier: RewardTier | null, claimed: number): { soldOut: boolean; remaining: number | null; status: 409 | null; error: string | null } {
  if (!tier || tier.limit == null) return { soldOut: false, remaining: null, status: null, error: null };
  const remaining = Math.max(0, tier.limit - claimed);
  if (remaining > 0) return { soldOut: false, remaining, status: null, error: null };
  return {
    soldOut: true,
    remaining: 0,
    status: 409,
    error: `${tier.label} is sold out. 0 of ${tier.limit} remain.`,
  };
}

export function tierFromSpend(tiers: LoyaltyTierRule[], qualifyingSpendCents: number): LoyaltyTierRule {
  const ordered = [...tiers].sort((a, b) => a.rank - b.rank);
  let chosen = ordered[0];
  for (const tier of ordered) {
    if (qualifyingSpendCents >= tier.minAnnualSpendCents) chosen = tier;
  }
  return chosen;
}

export function tierFromFundraiser(tiers: LoyaltyTierRule[], backedCents: number): LoyaltyTierRule | null {
  const ordered = [...tiers].sort((a, b) => a.rank - b.rank);
  let chosen: LoyaltyTierRule | null = null;
  for (const tier of ordered) {
    if (tier.fundraiserUnlockCents !== null && backedCents >= tier.fundraiserUnlockCents) chosen = tier;
  }
  return chosen;
}

export function higherTier(a: LoyaltyTierRule, b: LoyaltyTierRule | null): LoyaltyTierRule {
  if (!b) return a;
  return b.rank > a.rank ? b : a;
}

export type CreditBucket = "TRADE_IN" | "LOYALTY_REWARD" | "COFFEE_PERK";

export function bucketBalances(rows: Array<{ credit_bucket: string; amount_cents: number }>): Record<CreditBucket, number> {
  const balances: Record<CreditBucket, number> = { TRADE_IN: 0, LOYALTY_REWARD: 0, COFFEE_PERK: 0 };
  for (const row of rows) {
    if (row.credit_bucket === "TRADE_IN" || row.credit_bucket === "LOYALTY_REWARD" || row.credit_bucket === "COFFEE_PERK") {
      balances[row.credit_bucket] += row.amount_cents;
    }
  }
  return balances;
}

export function tradeInRedeemCapCents(usedBookSubtotalCents: number): number {
  return Math.floor(Math.max(0, usedBookSubtotalCents) / 2);
}

export function canRedeem(input: {
  bucket: CreditBucket;
  amountCents: number;
  balanceCents: number;
  usedBookSubtotalCents?: number;
  coffeeBarLive: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (input.amountCents <= 0) return { ok: false, error: "Enter a credit amount greater than zero." };
  if (input.amountCents > input.balanceCents) return { ok: false, error: "That bucket does not have enough credit." };
  if (input.bucket === "TRADE_IN") {
    const cap = tradeInRedeemCapCents(input.usedBookSubtotalCents ?? 0);
    if (input.amountCents > cap) return { ok: false, error: "Trade-in credit can cover up to half of a used-book purchase." };
  }
  if (input.bucket === "COFFEE_PERK" && !input.coffeeBarLive) {
    return { ok: false, error: "Coffee perk credit stays staged until the coffee bar opens." };
  }
  return { ok: true };
}

export function combinedRaisedCents(onlinePledgesCents: number, inStoreRaisedCents: number): number {
  return onlinePledgesCents + inStoreRaisedCents;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
