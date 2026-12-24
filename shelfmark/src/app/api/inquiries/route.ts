// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { createInquiry } from "@/lib/crm";
import { idempotencyKey, requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? "";
    const channel = url.searchParams.get("channel") ?? "";
    const q = (url.searchParams.get("q") ?? "").trim();
    const rows = await sql(
      `select i.*, (
          select body from inquiry_messages m
          where m.store_id = i.store_id and m.inquiry_id = i.id
          order by m.created_at desc limit 1
        ) as last_message
       from inquiries i
       where i.store_id = $1
         and ($2 = '' or i.status = $2)
         and ($3 = '' or i.channel = $3)
         and ($4 = '' or i.contact_name ilike $5 or coalesce(i.contact_email_normalized,'') ilike $5
              or coalesce(i.contact_phone_e164,'') ilike $5 or coalesce(i.subject,'') ilike $5)
       order by case when i.status = 'ESCALATED' then 0 else 1 end, i.created_at desc
       limit 100`,
      [session.store.id, status, channel, q, `%${q}%`],
    );
    const open = rows.filter((row) => (row as { status: string }).status !== "RESOLVED" && (row as { status: string }).status !== "SPAM").length;
    return json({ items: rows, openCount: open });
  });
}

export async function POST(request: Request) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const subject = text(body.subject) || "Staff inquiry";
    const message = text(body.body);
    if (!message) return json({ error: "Write the customer message." }, 400);
    const inquiry = await createInquiry({
      storeId: session.store.id,
      channel: text(body.channel) || "IN_STORE",
      category: text(body.category) || "GENERAL",
      subject,
      body: message,
      contactName: text(body.contact_name) || null,
      email: text(body.contact_email) || null,
      phone: text(body.contact_phone) || null,
      preferredContact: text(body.preferred_contact) || null,
      customerId: text(body.customer_id) || null,
      idempotencyKey: idempotencyKey(request, ""),
      senderType: "STAFF",
    });
    return json({ inquiry }, 201);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
