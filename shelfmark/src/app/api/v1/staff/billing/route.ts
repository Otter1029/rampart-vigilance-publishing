// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { loadEntitlements, requireOpenSeat } from "@/lib/entitlements";
import { json, readJson, text } from "@/lib/http";
import { insertGatedMembership } from "@/lib/membership-gate";
import { PILOT_OTHER_STORE } from "@/lib/pilot";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaffStore(request, false, async (session) => {
    const entitlements = await loadEntitlements(session.storeId);
    const steps = await sql<{ step_key: string; completed: boolean; completed_at: string | null }>(
      `select step_key, completed, completed_at::text
         from store_onboarding_steps where store_id = $1 order by step_key`,
      [session.storeId],
    );
    const invoices = await sql<{
      stripe_invoice_id: string;
      amount_cents: number;
      currency: string;
      status: string;
      created_at: string;
    }>(
      `select stripe_invoice_id, amount_cents, currency, status, created_at::text
         from subscription_invoices where store_id = $1 order by created_at desc limit 20`,
      [session.storeId],
    );
    const webhook = await sqlOne<{ last_event: string | null; processed: string; failed: string }>(
      `select max(processed_at)::text as last_event,
              count(*) filter (where status = 'PROCESSED')::text as processed,
              count(*) filter (where status = 'FAILED')::text as failed
         from billing_webhook_events where store_id = $1`,
      [session.storeId],
    );
    const rls = await sql<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('store_subscriptions','store_onboarding_steps','billing_webhook_events','subscription_invoices')`,
    );
    const buyback = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_buyback_rules where store_id = $1`,
      [session.storeId],
    );
    return json({
      sandbox_label: "Billing Sandbox — Live Charges Held Until Launch",
      live_charges: false,
      entitlements,
      onboarding: steps,
      invoices,
      webhook: {
        configured: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
        mode: process.env.STRIPE_WEBHOOK_SECRET?.trim() ? "signed" : "sandbox",
        last_event: webhook?.last_event ?? null,
        processed: Number(webhook?.processed ?? 0),
        failed: Number(webhook?.failed ?? 0),
      },
      rls_canary: {
        ok: rls.length === 4 && rls.every((row) => row.relrowsecurity && row.relforcerowsecurity),
        tables: rls,
      },
      buyback_rules: Number(buyback?.n ?? 0),
    });
  });
}

export async function POST(request: Request) {
    return withStaffStore(request, true, async (session) => {
    if (!canApprove(session.role)) return json({ error: "Only an owner or manager can add a seat." }, 403);
    const blocked = await requireOpenSeat(session.storeId);
    if (blocked) return blocked;
    const body = await readJson(request);
    const userSub = text(body.user_sub);
    const role = text(body.role).toUpperCase() || "CLERK";
    if (!userSub) return json({ error: "Enter the teammate account id." }, 400);
    if (role !== "CLERK" && role !== "CO_OWNER_MANAGER") {
      return json({ error: "Add a clerk or manager seat." }, 400);
    }
    const inserted = await insertGatedMembership({
      userSub,
      storeId: session.storeId,
      role,
      displayName: text(body.display_name) || null,
    });
    if (inserted === "pilot_blocked") return json({ error: PILOT_OTHER_STORE }, 409);
    if (inserted === "exists") return json({ error: "That teammate is already on this store." }, 409);
    if (inserted !== "ok") return json({ error: "Could not add that teammate." }, 400);
    return json({ ok: true, entitlements: await loadEntitlements(session.storeId) });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
