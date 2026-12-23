// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { intOrNull, readJson, text } from "@/lib/http";
import { isValidIsbn13 } from "@/lib/isbn";
import { lookupComps, recalcFromComp, recordManualComp } from "@/lib/pricing-comps";
import { requireSession } from "@/lib/auth";
import type { BuybackCategory, UsedGrade } from "@/lib/buyback";

export const dynamic = "force-dynamic";

async function staffStore(request: Request) {
  const headerStore = request.headers.get("x-store-id");
  if (headerStore) {
    const session = await requireApiSession(request, { mutation: request.method !== "GET" });
    if (session instanceof Response) return session;
    return session.store.id;
  }
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  return session.store.id;
}

export async function GET(request: Request) {
  const storeId = await staffStore(request);
  if (storeId instanceof Response) return storeId;
  const isbn = new URL(request.url).searchParams.get("isbn") ?? "";
  const result = await lookupComps(storeId, isbn);
  if (!result) return apiFail(request, 400, "VALIDATION_FAILED", "Enter a valid ISBN-13.", storeId);
  return apiOk(request, result, 200, storeId);
}

export async function POST(request: Request) {
  const storeId = await staffStore(request);
  if (storeId instanceof Response) return storeId;
  const body = await readJson(request);
  const isbn13 = text(body.isbn).replace(/[^0-9Xx]/g, "");
  const price = intOrNull(body.price_cents);
  const source = text(body.source) || "manual";
  if (!isValidIsbn13(isbn13) || price === null || price <= 0) {
    return apiFail(request, 400, "VALIDATION_FAILED", "Enter an ISBN-13 and a competitor price.", storeId);
  }
  await recordManualComp(storeId, isbn13, source, price);
  const quote = recalcFromComp({
    priceCents: price,
    grade: (text(body.condition_grade) || "VG") as UsedGrade,
    category: (text(body.buyback_category) || "OTHER") as BuybackCategory,
    onHand: intOrNull(body.on_hand) ?? 0,
  });
  return apiOk(request, { isbn13, comp_source: source, comp_price_cents: price, ...quote }, 200, storeId);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
