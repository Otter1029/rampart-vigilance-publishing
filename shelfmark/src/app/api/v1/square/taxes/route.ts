// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { sql } from "@/lib/db";
import { activeSquareEnvironment, testSquareConnection } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] });
  if (session instanceof Response) return session;
  const environment = await activeSquareEnvironment(session.store.id);
  const result = await testSquareConnection(session.store.id, environment);
  const mappings = await sql(
    `select tax_category, square_tax_id, square_tax_name, rate_bps from square_tax_mappings where store_id = $1 and environment = $2`,
    [session.store.id, environment],
  );
  return apiOk(request, { taxes: result.taxes, mappings }, 200, session.store.id);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
