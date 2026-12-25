// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { json } from "@/lib/http";
import { withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const tiers = await sql(`select * from loyalty_tiers where store_id = $1 order by rank`, [session.store.id]);
    return json({ tiers });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
