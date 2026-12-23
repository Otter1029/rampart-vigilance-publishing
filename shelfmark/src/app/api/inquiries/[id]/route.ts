// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireStaff, requireWriter } from "@/lib/staff";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["NEW", "OPEN", "WAITING_CUSTOMER", "ESCALATED", "RESOLVED", "SPAM"]);

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Inquiry not found." }, 404);
  const inquiry = await sqlOne(`select * from inquiries where store_id = $1 and id = $2`, [session.store.id, id]);
  if (!inquiry) return json({ error: "Inquiry not found." }, 404);
  const messages = await sql(
    `select * from inquiry_messages where store_id = $1 and inquiry_id = $2 order by created_at`,
    [session.store.id, id],
  );
  const wishlist = (inquiry as { wishlist_id: string | null }).wishlist_id
    ? await sqlOne(`select id, request_id, request_type, title, status, isbn_13 from customer_wishlists where store_id = $1 and id = $2`, [
        session.store.id,
        (inquiry as { wishlist_id: string }).wishlist_id,
      ])
    : null;
  return json({ inquiry, messages, wishlist });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Inquiry not found." }, 404);
  const body = await readJson(request);
  const status = text(body.status);
  if (status && !STATUSES.has(status)) return json({ error: "Unknown inquiry status." }, 400);
  const row = await sqlOne(
    `update inquiries set
       status = coalesce(nullif($3, ''), status),
       priority = coalesce(nullif($4, ''), priority),
       assigned_to_sub = coalesce($5, assigned_to_sub),
       category = coalesce(nullif($6, ''), category),
       resolved_at = case when $3 = 'RESOLVED' then now() when $3 <> '' and $3 <> 'RESOLVED' then null else resolved_at end,
       updated_at = now()
     where store_id = $1 and id = $2
     returning *`,
    [session.store.id, id, status, text(body.priority), text(body.assigned_to_sub) || null, text(body.category)],
  );
  if (!row) return json({ error: "Inquiry not found." }, 404);
  return json({ inquiry: row });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
