// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "./db";

export async function cancelStoreSubscriptionIfConfigured(storeId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  const row = await sqlOne<{ stripe_subscription_id: string | null }>(
    `select stripe_subscription_id from store_subscriptions where store_id = $1`,
    [storeId],
  );
  const subscriptionId = row?.stripe_subscription_id?.trim() ?? "";
  if (!secret || !subscriptionId) return { ok: true };
  try {
    const response = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${secret}` },
    });
    if (!response.ok && response.status !== 404) {
      return { ok: false, error: "Could not cancel the store subscription. Try again." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not cancel the store subscription. Try again." };
  }
}
