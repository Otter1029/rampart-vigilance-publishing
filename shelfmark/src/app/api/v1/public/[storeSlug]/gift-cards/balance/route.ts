// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { publicGiftCardBalanceByWebAddress } from "@/lib/gift-cards";
import { json, readJson, text } from "@/lib/http";
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  await ensureStoreReady();
  const { storeSlug } = await context.params;
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return json({ error: "Too many gift card lookups. Try again shortly." }, 429);
  }
  const body = await readJson(request);
  const code = text(body.code);
  if (!code) return json({ error: "Enter a gift card code." }, 400);
  const card = await publicGiftCardBalanceByWebAddress(storeSlug, code);
  if (!card) return json({ error: "Gift card not found." }, 404);
  return json({ gift_card: card });
}
