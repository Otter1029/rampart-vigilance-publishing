// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { lookupGiftCard, publicGiftCardView } from "@/lib/gift-cards";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireCounterStaff } from "@/lib/staff-roles";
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
  const code = text(body.code);
  if (!code) return json({ error: "Enter a gift card code." }, 400);
  const card = await lookupGiftCard(session.storeId, code);
  if (!card) return json({ error: "Gift card not found." }, 404);
  return json({ gift_card: publicGiftCardView(card) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
