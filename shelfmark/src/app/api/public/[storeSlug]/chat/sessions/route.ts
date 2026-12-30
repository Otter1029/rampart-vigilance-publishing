// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { openSession } from "@/lib/chat-engine";
import { corsHeaders, requirePublicStore } from "@/lib/public-chat";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicStore(request, storeSlug);
  if ("error" in auth) return auth.error;
  const session = await openSession(auth.storeId, auth.keyId, auth.origin || "");
  return Response.json(session, { headers: corsHeaders(auth.origin) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
