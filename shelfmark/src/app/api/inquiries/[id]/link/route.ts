// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { allocateCode, yymm } from "@/lib/inventory";
import { requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Inquiry not found." }, 404);
    const inquiry = await sqlOne<{ id: string; contact_name: string | null; contact_phone_e164: string | null; contact_email_normalized: string | null; preferred_contact: string | null; subject: string | null }>(
      `select id, contact_name, contact_phone_e164, contact_email_normalized, preferred_contact, subject from inquiries where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    if (!inquiry) return json({ error: "Inquiry not found." }, 404);
    const body = await readJson(request);
    let wishlistId = text(body.wishlist_id);
    if (wishlistId) {
      if (!isUuid(wishlistId)) return json({ error: "Customer request not found." }, 404);
      const existing = await sqlOne(`select id from customer_wishlists where store_id = $1 and id = $2`, [session.store.id, wishlistId]);
      if (!existing) return json({ error: "Customer request not found." }, 404);
    } else {
      const created = body.create_wishlist && typeof body.create_wishlist === "object" ? (body.create_wishlist as Record<string, unknown>) : body;
      const title = text(created.title) || inquiry.subject || "";
      const customer = text(created.customer_name) || inquiry.contact_name || "Guest";
      if (!title) return json({ error: "A title is required to open a hold or special order." }, 400);
      const requestId = await allocateCode(
        session.store.id,
        `wishlist-${yymm()}`,
        (n) => `SO-${yymm()}-${String(n).padStart(3, "0")}`,
        `select id from customer_wishlists where store_id = $1 and request_id = $2`,
      );
      const hold = text(created.request_type) === "HOLD" || text(body.action) === "hold";
      const row = await sqlOne<{ id: string }>(
        `insert into customer_wishlists (
           store_id, request_id, request_type, customer_name, phone, email, preferred_contact, title, author, isbn_13, status, notes
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
        [
          session.store.id,
          requestId,
          text(created.request_type) === "USED_WISH_LIST" ? "USED_WISH_LIST" : "NEW_SPECIAL_ORDER",
          customer,
          text(created.phone) || inquiry.contact_phone_e164,
          text(created.email) || inquiry.contact_email_normalized,
          ["CALL", "TEXT", "EMAIL"].includes(text(created.preferred_contact) || inquiry.preferred_contact || "") ? (text(created.preferred_contact) || inquiry.preferred_contact) : "CALL",
          title,
          text(created.author) || null,
          text(created.isbn_13) || null,
          hold ? "ARRIVED_HOLD_SHELF" : "NEW_REQUEST",
          hold ? "Hold requested from the inquiries inbox. Staff confirms pickup." : "Special order opened from the inquiries inbox.",
        ],
      );
      wishlistId = row?.id ?? "";
    }
    await sql(`update inquiries set wishlist_id = $3, status = 'OPEN', updated_at = now() where store_id = $1 and id = $2`, [session.store.id, id, wishlistId]);
    const wishlist = await sqlOne(`select * from customer_wishlists where store_id = $1 and id = $2`, [session.store.id, wishlistId]);
    return json({ wishlist });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
