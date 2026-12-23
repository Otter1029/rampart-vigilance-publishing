// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { activeSquareEnvironment, testSquareConnection } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] });
  if (session instanceof Response) return session;
  const environment = await activeSquareEnvironment(session.store.id);
  const result = await testSquareConnection(session.store.id, environment);
  return apiOk(request, { locations: result.locations, mapped_location_id: session.store.square_location_id }, 200, session.store.id);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
