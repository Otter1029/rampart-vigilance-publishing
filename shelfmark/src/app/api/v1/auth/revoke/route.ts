// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { revokeRefresh } from "@/lib/api-auth";
import { apiOk } from "@/lib/api-v1";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireApiSession(request, { storeRequired: false, mutation: true });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const scope = text(body.scope) === "all" ? "all" : "device";
  await revokeRefresh({ userSub: session.identity.sub, refreshToken: text(body.refresh_token) || null, scope });
  return apiOk(request, { revoked: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
