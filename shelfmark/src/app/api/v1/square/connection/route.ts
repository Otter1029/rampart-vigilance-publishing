// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { activeSquareEnvironment } from "@/lib/square-sync";
import { loadSquareConfig } from "@/lib/square";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const environment = await activeSquareEnvironment(session.store.id);
    const config = await loadSquareConfig(session.store.id);
    return apiOk(request, {
      environment,
      status: config.accessToken ? "CONNECTED_WITH_WARNINGS" : "IDLE",
      merchant_id_masked: null,
      locations_count: session.store.square_location_id ? 1 : 0,
      scopes_granted: [],
      scopes_missing: [],
      last_checked_at: null,
      token_present: Boolean(config.accessToken),
    }, 200, session.store.id);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
