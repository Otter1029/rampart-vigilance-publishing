// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { activeSquareEnvironment, testSquareConnection } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const environment = await activeSquareEnvironment(session.store.id);
    const result = await testSquareConnection(session.store.id, environment);
    return apiOk(request, { locations: result.locations, mapped_location_id: session.store.square_location_id }, 200, session.store.id);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
