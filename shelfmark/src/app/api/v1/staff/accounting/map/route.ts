// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { loadAccountMap, saveAccountMap, type AccountMap } from "@/lib/accounting-export";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireOwnerManager } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaffStore(request);
  if (session instanceof Response) return session;
  const blocked = requireOwnerManager(session);
  if (blocked) return blocked;
  return json({ map: await loadAccountMap(session.storeId) });
}

export async function PUT(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireOwnerManager(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const patch: Partial<AccountMap> = {};
  const fields: Array<keyof AccountMap> = [
    "target_system",
    "sales_revenue_acct",
    "sales_tax_payable_acct",
    "buyback_cogs_acct",
    "store_credit_liability_acct",
    "gift_card_liability_acct",
    "clearing_square_acct",
    "clearing_stripe_acct",
    "clearing_external_acct",
    "clearing_cash_acct",
    "processor_fee_expense_acct",
  ];
  for (const field of fields) {
    const value = text(body[field]);
    if (value) (patch as Record<string, string>)[field] = value.slice(0, 80);
  }
  return json({ map: await saveAccountMap(session.storeId, patch, session.userSub) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
