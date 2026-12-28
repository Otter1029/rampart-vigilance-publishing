// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { checkoutSale, type CheckoutTender } from "@/lib/checkout";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff, requireOwnerOrManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

function invalidCheckoutUuid(items: unknown, tenders: unknown): string | null {
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const catalogItemId = (item as { catalog_item_id?: unknown }).catalog_item_id;
      if (catalogItemId == null || catalogItemId === "") continue;
      if (typeof catalogItemId !== "string" || !isUuid(catalogItemId)) {
        return "Each checkout item needs a valid catalog item id.";
      }
    }
  }
  if (Array.isArray(tenders)) {
    for (const tender of tenders) {
      if (!tender || typeof tender !== "object") continue;
      const customerId = (tender as { customer_id?: unknown }).customer_id;
      if (customerId == null || customerId === "") continue;
      if (typeof customerId !== "string" || !isUuid(customerId)) {
        return "Store credit tender needs a valid customer id.";
      }
    }
  }
  return null;
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const tenders = Array.isArray(body.tenders) ? body.tenders as CheckoutTender[] : [];
    const items = Array.isArray(body.items)
      ? (body.items as Array<{ catalog_item_id?: string; qty?: number; title?: string; unit_price_cents?: number; gift_card?: boolean }>).map((item) => ({
        ...item,
        gift_card: item.gift_card === true,
      }))
      : [];
    if (!items.length) return json({ error: "Add at least one item." }, 400);
    if (items.some((item) => !item.catalog_item_id)) {
      const blockedCustom = requireOwnerOrManager(session);
      if (blockedCustom) return json({ error: "Only an owner or manager can sell a custom item." }, 403);
    }
    const invalid = invalidCheckoutUuid(items, body.tenders);
    if (invalid) return json({ error: invalid, code: "INVALID_UUID" }, 400);
    try {
      const result = await checkoutSale({
        storeId: session.storeId,
        actor: session.userSub,
        orderRef: text(body.order_ref) || undefined,
        idempotencyKey: text(body.idempotency_key) || text(request.headers.get("idempotency-key")) || crypto.randomUUID(),
        subtotalCents: Number(body.subtotal_cents),
        taxCents: Number(body.tax_cents ?? 0),
        tenders,
        items,
        giftCardSale: body.gift_card_sale === true,
        cashTenderedCents: Number(body.cash_tendered_cents ?? 0),
        changeDueCents: Number(body.change_due_cents ?? 0),
      });
      return json({ ...result, sandbox: true, live_charges: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout failed.";
      if (/22P02|invalid input syntax for type uuid/i.test(message)) {
        return json({ error: "Send valid catalog item and customer ids.", code: "INVALID_UUID" }, 400);
      }
      const code = error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "string"
        ? (error as { code: string }).code
        : undefined;
      return json(code ? { error: message, code } : { error: message }, errorStatus(error, 400));
    }
  });
}
