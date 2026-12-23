// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireSession } from "@/lib/auth";
import { sql } from "@/lib/db";
import { csvResponse } from "@/lib/http";
import { toCsv } from "@/lib/money";
import { requireManager } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const manager = requireManager(session);
  if (manager) return manager;
  const rows = await sql<{ email_normalized: string; display_name: string | null }>(
    `select email_normalized, display_name from customer_accounts
     where store_id = $1 and newsletter_opt_in = true and deleted_at is null
     order by email_normalized`,
    [session.store.id],
  );
  return csvResponse("newsletter-subscribers.csv", toCsv(["email", "name"], rows.map((row) => [row.email_normalized, row.display_name])));
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
