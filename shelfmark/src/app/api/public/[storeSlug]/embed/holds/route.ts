// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { createInquiry } from "@/lib/crm";
import { embedCorsHeaders, embedPreflight, requirePublicEmbed } from "@/lib/embed-public";
import { readJson, text } from "@/lib/http";
import { allocateCode, yyyymm } from "@/lib/inventory";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return embedPreflight(request, storeSlug);
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const body = await readJson(request);
  if (text(body.hp_field)) return Response.json({ error: "widget_unavailable" }, { status: 400, headers: embedCorsHeaders(auth.origin, true) });
  const itemId = text(body.catalog_item_id);
  const name = text(body.contact_name);
  const email = text(body.email);
  if (!itemId || !name || !email.includes("@")) {
    return Response.json({ error: "Add your name, email, and the title to hold." }, { status: 400, headers: embedCorsHeaders(auth.origin, true) });
  }
  const item = await sqlOne<{ title: string; author: string | null; isbn_13: string | null }>(
    `select title, author, isbn_13 from catalog_items
      where store_id = $1 and id = $2 and qty_on_hand > 0 and is_sample = false`,
    [auth.storeId, itemId],
  );
  if (!item) return Response.json({ error: "That title is not on the shelf right now." }, { status: 404, headers: embedCorsHeaders(auth.origin, true) });
  const requestId = await allocateCode(
    auth.storeId,
    `wish-${yyyymm()}`,
    (n) => `WL-${yyyymm()}-${String(n).padStart(4, "0")}`,
    `select id from customer_wishlists where store_id = $1 and request_id = $2`,
  );
  await sql(
    `insert into customer_wishlists (
       store_id, request_id, request_type, customer_name, email, preferred_contact, title, author, isbn_13, notes
     ) values ($1,$2,'USED_WISH_LIST',$3,$4,'EMAIL',$5,$6,$7,$8)`,
    [auth.storeId, requestId, name, email, item.title, item.author, item.isbn_13, "Hold requested from the website embed. Staff confirms before any hold."],
  );
  const inquiry = await createInquiry({
    storeId: auth.storeId,
    channel: "WEB_FORM",
    category: "USED_WISH_LIST",
    subject: `Website hold: ${item.title}`,
    body: `${name} asked to hold ${item.title}.`,
    contactName: name,
    email,
    preferredContact: "EMAIL",
    idempotencyKey: request.headers.get("idempotency-key"),
  });
  return Response.json(
    { ok: true, request_id: requestId, inquiryRef: inquiry.inquiry_number },
    { status: 201, headers: embedCorsHeaders(auth.origin, true) },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
