// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { escalateChat } from "@/lib/chat-engine";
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
  if (text(body.hp_field)) return Response.json({ error: "widget_unavailable" }, { status: 400, headers: corsHeaders(auth.origin) });
  const result = await escalateChat(session, {
    category: text(body.category) || "GENERAL",
    contactName: text(body.contact_name) || undefined,
    email: text(body.email) || undefined,
    phone: text(body.phone) || undefined,
    preferredContact: text(body.preferred_contact) || undefined,
    message: text(body.message) || "Customer asked for a bookseller.",
    title: text(body.title) || undefined,
    author: text(body.author) || undefined,
    isbn13: text(body.isbn_13) || undefined,
  });
  return Response.json(result, { headers: corsHeaders(auth.origin) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
