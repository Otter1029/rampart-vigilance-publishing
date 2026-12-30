// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { publicGiftCardBalanceByWebAddress } from "@/lib/gift-cards";
import { json, readJson, text } from "@/lib/http";
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  const body = await readJson(request);
  const storeWebAddress = text(body.store_web_address) || text(body.store);
  if (!storeWebAddress) return json({ error: "Enter the store web address." }, 400);
  if (!(await allowPublicRequest(storeWebAddress, clientIp(request)))) {
    return json({ error: "Too many gift card lookups. Try again shortly." }, 429);
  }
  const code = text(body.code);
  if (!code) return json({ error: "Enter a gift card code." }, 400);
  const card = await publicGiftCardBalanceByWebAddress(storeWebAddress, code);
  if (!card) return json({ error: "Gift card not found." }, 404);
  return json({ gift_card: card });
}
