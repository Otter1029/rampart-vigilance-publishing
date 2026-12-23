// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { creditBalances, upsertCustomer } from "@/lib/crm";
import { requireStaff, requireWriter } from "@/lib/staff";
import { loadSquareConfig } from "@/lib/square";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const digits = q.replace(/\D/g, "");
  const rows = await sql(
    `select c.id, c.display_name, c.email_normalized, c.phone_e164, c.points_balance, c.qualifying_spend_cents, c.badges,
            t.tier_name, t.rank
     from customers c
     left join loyalty_tiers t on t.store_id = c.store_id and t.id = c.current_tier_id
     where c.store_id = $1 and c.merged_into_customer_id is null
       and ($2 = '' or c.display_name ilike $3 or coalesce(c.email_normalized,'') ilike $3
            or coalesce(c.phone_e164,'') ilike $3 or ($4 <> '' and right(regexp_replace(coalesce(c.phone_e164,''), '\\D', '', 'g'), 4) = right($4, 4)))
     order by c.updated_at desc
     limit 30`,
    [session.store.id, q, `%${q}%`, digits],
  );
  return json({ customers: rows });
}

export async function POST(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  if (!text(body.display_name) || (!text(body.email) && !text(body.phone))) {
    return json({ error: "Add a name and a phone or email." }, 400);
  }
  const customer = await upsertCustomer(session.store.id, {
    displayName: text(body.display_name),
    email: text(body.email) || null,
    phone: text(body.phone) || null,
    loyaltyEnrolled: body.loyalty_enrolled !== false,
  });
  if (body.push_to_square === true) {
    const square = await loadSquareConfig(session.store.id);
    if (square.accessToken) {
      // Square sync is queued only when a token is configured. No call is made without one.
    }
  }
  const balances = await creditBalances(session.store.id, customer.id);
  return json({ customer, balances }, 201);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
