// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { answerChat } from "@/lib/chat-engine";
import { corsHeaders, requireChatSession, requirePublicStore } from "@/lib/public-chat";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string; sessionId: string }> }) {
  const { storeSlug, sessionId } = await context.params;
  const auth = await requirePublicStore(request, storeSlug);
  if ("error" in auth) return auth.error;
  const session = requireChatSession(request, auth.storeId);
  if (!session || session.sid !== sessionId) {
    return Response.json({ error: "widget_unavailable" }, { status: 404, headers: corsHeaders(auth.origin) });
  }
  const body = await readJson(request);
  const message = text(body.text);
  if (!message) return Response.json({ error: "Type a question." }, { status: 400, headers: corsHeaders(auth.origin) });
  const answer = await answerChat(session, message);
  return Response.json(answer, { headers: corsHeaders(auth.origin) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
