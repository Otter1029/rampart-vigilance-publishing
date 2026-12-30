// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { idempotencyKey, requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Inquiry not found." }, 404);
    const inquiry = await sqlOne(`select id from inquiries where store_id = $1 and id = $2`, [session.store.id, id]);
    if (!inquiry) return json({ error: "Inquiry not found." }, 404);
    const body = await readJson(request);
    const message = text(body.body);
    if (!message) return json({ error: "Write a reply." }, 400);
    const visibility = text(body.visibility) === "INTERNAL_NOTE" ? "INTERNAL_NOTE" : "CUSTOMER";
    const key = idempotencyKey(request, "");
    const row = await sqlOne(
      `insert into inquiry_messages (store_id, inquiry_id, sender_type, sender_sub, visibility, body, delivery_status, idempotency_key)
       values ($1,$2,'STAFF',$3,$4,$5,$6,$7)
       returning *`,
      [
        session.store.id,
        id,
        session.identity.sub,
        visibility,
        message.slice(0, 8000),
        visibility === "CUSTOMER" ? "DRAFT_PENDING_APPROVAL" : "LOGGED",
        key || null,
      ],
    );
    await sql(
      `update inquiries set status = case when status in ('NEW','ESCALATED') then 'OPEN' else status end,
         first_response_at = coalesce(first_response_at, now()), updated_at = now()
       where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    return json({ message: row, note: "Reply saved for staff approval. Nothing was emailed or texted." }, 201);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
