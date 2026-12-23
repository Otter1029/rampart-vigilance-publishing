// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { allocateCode, yymm } from "@/lib/inventory";
import { normalizeScan } from "@/lib/isbn";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const rows = await sql(`select * from customer_wishlists where store_id = $1 order by created_at desc`, [session.store.id]);
  return json({ requests: rows });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const title = text(body.title);
  const customer = text(body.customer_name);
  if (!title || !customer) return json({ error: "Customer name and title are required." }, 400);
  const rawIsbn = text(body.isbn_13);
  const scanned = rawIsbn ? normalizeScan(rawIsbn) : null;
  if (scanned?.checkDigitFailed) return json({ error: "ISBN check digit failed." }, 400);
  const isbn = scanned?.isbn13 ?? "";
  if (rawIsbn && !isbn) return json({ error: "ISBN-13 is not valid." }, 400);
  const requestId = await allocateCode(
    session.store.id,
    `wishlist-${yymm()}`,
    (n) => `SO-${yymm()}-${String(n).padStart(3, "0")}`,
    `select id from customer_wishlists where store_id = $1 and request_id = $2`,
  );
  const row = await sqlOne(
    `insert into customer_wishlists (
      store_id, request_id, request_type, customer_name, phone, email, preferred_contact, title, author, isbn_13, notes
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
    [
      session.store.id,
      requestId,
      text(body.request_type) === "USED_WISH_LIST" ? "USED_WISH_LIST" : "NEW_SPECIAL_ORDER",
      customer,
      text(body.phone) || null,
      text(body.email) || null,
      ["CALL", "TEXT", "EMAIL"].includes(text(body.preferred_contact)) ? text(body.preferred_contact) : "CALL",
      title,
      text(body.author) || null,
      isbn || null,
      text(body.notes) || null,
    ],
  );
  return json({ request: row });
}

export async function PATCH(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const id = text(body.id);
  if (!isUuid(id)) return json({ error: "Customer request not found." }, 404);
  const status = text(body.status);
  const allowed = ["NEW_REQUEST", "QUEUED_FOR_WEEKLY_ORDER", "ORDERED", "ARRIVED_HOLD_SHELF", "NOTIFIED", "PICKED_UP", "EXPIRED_SHELVED", "CANCELED"];
  if (!allowed.includes(status)) return json({ error: "Unknown request status." }, 400);
  await sql(
    `update customer_wishlists
     set status = $3, date_notified = case when $3 = 'NOTIFIED' then current_date else date_notified end, updated_at = now()
     where store_id = $1 and id = $2`,
    [session.store.id, id, status],
  );
  return json({ ok: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
