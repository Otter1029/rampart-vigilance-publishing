// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { matchCustomer, upsertCustomer } from "@/lib/crm";
import { requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Inquiry not found." }, 404);
    const inquiry = await sqlOne<{ id: string; contact_name: string | null }>(
      `select id, contact_name from inquiries where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    if (!inquiry) return json({ error: "Inquiry not found." }, 404);
    const body = await readJson(request);
    const customerId = text(body.customer_id);
    const customer = customerId && isUuid(customerId)
      ? await sqlOne(`select id from customers where store_id = $1 and id = $2 and merged_into_customer_id is null`, [session.store.id, customerId])
      : await matchCustomer(session.store.id, { email: text(body.email) || null, phone: text(body.phone) || null })
        ?? await upsertCustomer(session.store.id, {
          displayName: inquiry.contact_name,
          email: text(body.email) || null,
          phone: text(body.phone) || null,
          loyaltyEnrolled: true,
        });
    if (!customer) return json({ error: "Customer not found." }, 404);
    await sql(`update inquiries set customer_id = $3, updated_at = now() where store_id = $1 and id = $2`, [session.store.id, id, customer.id]);
    return json({ customer });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
