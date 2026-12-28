// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";
import { createFounderCheckout, type FounderInterval } from "@/lib/stripe-billing";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    if (session.role !== "OWNER") {
      return Response.json({ error: "Only the store owner can start founder checkout." }, { status: 403 });
    }
    const body = await readJson(request);
    const intervalRaw = text(body.interval).toLowerCase();
    const interval: FounderInterval | "" = intervalRaw === "year" || intervalRaw === "yearly"
      ? "year"
      : intervalRaw === "month" || intervalRaw === "monthly" || intervalRaw === ""
        ? "month"
        : "";
    if (!interval) return Response.json({ error: "Choose the monthly or yearly founder plan." }, { status: 400 });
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
