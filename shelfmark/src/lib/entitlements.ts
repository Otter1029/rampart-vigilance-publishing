// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "./db";
import { json } from "./http";
import { singleStorePilotOn } from "./pilot";

export type PlanTier = "TRIAL" | "FOUNDER" | "STANDARD" | "PRO" | "PAUSED";

export type StoreEntitlements = {
  storeId: string;
  planTier: PlanTier;
  seatLimit: number;
  seatsUsed: number;
  whiteLabelEnabled: boolean;
  customDomainEnabled: boolean;
  billingStatus: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  showPoweredByBadge: boolean;
};

export const PLAN_DEFAULTS: Record<PlanTier, { seatLimit: number; whiteLabelEnabled: boolean; customDomainEnabled: boolean }> = {
  TRIAL: { seatLimit: 3, whiteLabelEnabled: false, customDomainEnabled: false },
  FOUNDER: { seatLimit: 5, whiteLabelEnabled: false, customDomainEnabled: false },
  STANDARD: { seatLimit: 5, whiteLabelEnabled: false, customDomainEnabled: false },
  PRO: { seatLimit: 25, whiteLabelEnabled: true, customDomainEnabled: true },
  PAUSED: { seatLimit: 1, whiteLabelEnabled: false, customDomainEnabled: false },
};

export function entitlementsForPlan(planTier: PlanTier, seatsUsed = 0): Omit<StoreEntitlements, "storeId" | "billingStatus" | "trialEndsAt" | "currentPeriodEnd"> {
  const defaults = PLAN_DEFAULTS[planTier];
  return {
    planTier,
    seatLimit: defaults.seatLimit,
    seatsUsed,
    whiteLabelEnabled: defaults.whiteLabelEnabled,
    customDomainEnabled: defaults.customDomainEnabled,
    showPoweredByBadge: !defaults.whiteLabelEnabled,
  };
}

export async function loadEntitlements(storeId: string): Promise<StoreEntitlements> {
  const row = await sqlOne<{
    plan_tier: PlanTier;
    seat_limit: number;
    white_label_enabled: boolean;
    custom_domain_enabled: boolean;
    billing_status: string;
    trial_ends_at: string | null;
    current_period_end: string | null;
    seats_used: string;
  }>(
    `select s.plan_tier, s.seat_limit, s.white_label_enabled, s.custom_domain_enabled, s.billing_status,
            s.trial_ends_at::text, s.current_period_end::text,
            (select count(*)::text from store_memberships m where m.store_id = s.store_id) as seats_used
       from store_subscriptions s
      where s.store_id = $1`,
    [storeId],
  );
  if (!row) {
    const fallback = entitlementsForPlan("TRIAL");
    return {
      storeId,
      ...fallback,
      billingStatus: "TRIALING",
      trialEndsAt: null,
      currentPeriodEnd: null,
    };
  }
  const store = await sqlOne<{ is_flagship: boolean }>(`select is_flagship from stores where id = $1`, [storeId]);
  const grandfathered = Boolean(store?.is_flagship) && singleStorePilotOn();
  const trialExpired = row.plan_tier === "TRIAL"
    && Boolean(row.trial_ends_at)
    && Date.parse(row.trial_ends_at ?? "") <= Date.now();
  if (!grandfathered && trialExpired) {
    const pausedPlan = entitlementsForPlan("PAUSED", Number(row.seats_used ?? 0));
    return {
      storeId,
      ...pausedPlan,
      billingStatus: "PAUSED",
      trialEndsAt: row.trial_ends_at,
      currentPeriodEnd: row.current_period_end,
    };
  }
  const paused = row.plan_tier === "PAUSED" || row.billing_status === "PAUSED";
  return {
    storeId,
    planTier: row.plan_tier,
    seatLimit: row.seat_limit,
    seatsUsed: Number(row.seats_used ?? 0),
    whiteLabelEnabled: !paused && row.white_label_enabled,
    customDomainEnabled: !paused && row.custom_domain_enabled,
    billingStatus: row.billing_status,
    trialEndsAt: row.trial_ends_at,
    currentPeriodEnd: row.current_period_end,
    showPoweredByBadge: paused || !row.white_label_enabled,
  };
}

export function seatLimitReached(entitlements: StoreEntitlements): boolean {
  return entitlements.seatsUsed >= entitlements.seatLimit;
}

export async function requireWhiteLabel(storeId: string): Promise<Response | null> {
  const entitlements = await loadEntitlements(storeId);
  if (!entitlements.whiteLabelEnabled) {
    return json({
      error: "STANDARD keeps the Powered by CypressBound badge. PRO unlocks full white-label.",
      code: "PRO_TIER_REQUIRED",
    }, 403);
  }
  return null;
}

export async function requireCustomDomain(storeId: string): Promise<Response | null> {
  const entitlements = await loadEntitlements(storeId);
  if (!entitlements.customDomainEnabled) {
    return json({ error: "Custom domains need the PRO plan.", code: "PRO_TIER_REQUIRED" }, 403);
  }
  return null;
}

export async function requireOpenSeat(storeId: string): Promise<Response | null> {
  const entitlements = await loadEntitlements(storeId);
  if (seatLimitReached(entitlements)) {
    return json({
      error: `This plan allows ${entitlements.seatLimit} seats.`,
      code: "SEAT_LIMIT_REACHED",
      seat_limit: entitlements.seatLimit,
      seats_used: entitlements.seatsUsed,
    }, 403);
  }
  return null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
