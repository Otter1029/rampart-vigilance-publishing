// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";
import { createFounderCheckout, type FounderInterval } from "@/lib/stripe-billing";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    if (!canApprove(session.role)) {
      return Response.json({ error: "Only the store owner or a manager can start founder checkout." }, { status: 403 });
    }
    const body = await readJson(request);
    const requestedStore = text(body.store_id);
    if (requestedStore && requestedStore !== session.storeId) {
      return Response.json({ error: "That store is not available to this account." }, { status: 403 });
    }
    const intervalRaw = text(body.interval).toLowerCase();
    const interval: FounderInterval | "" = intervalRaw === "year" ? "year" : intervalRaw === "month" ? "month" : "";
    if (!interval) return Response.json({ error: "Choose the monthly or annual founder plan." }, { status: 400 });
    const account = await sqlOne<{ email: string }>(
      `select email from staff_accounts where user_sub = $1`,
      [session.userSub],
    );
    return createFounderCheckout({
      storeId: session.storeId,
      interval,
      email: account?.email ?? "",
      request,
    });
  });
}
