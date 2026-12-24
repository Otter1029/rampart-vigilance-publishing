// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { issueGiftCard, publicGiftCardView } from "@/lib/gift-cards";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireCounterStaff(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const cardType = text(body.card_type).toUpperCase() === "PHYSICAL" ? "PHYSICAL" : "DIGITAL";
  try {
    const issued = await issueGiftCard({
      storeId: session.storeId,
      cardType,
      amountCents: Number(body.amount_cents),
      actor: session.userSub,
      idempotencyKey: text(body.idempotency_key) || crypto.randomUUID(),
      code: text(body.code) || undefined,
      recipientName: text(body.recipient_name) || null,
      recipientEmail: text(body.recipient_email) || null,
    });
    return json({
      gift_card: publicGiftCardView(issued.card),
      code: issued.replayed ? null : issued.code,
      shown_once: !issued.replayed,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not issue the gift card." }, errorStatus(error, 400));
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
