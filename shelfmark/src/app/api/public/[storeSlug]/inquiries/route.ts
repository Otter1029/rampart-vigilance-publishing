// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createInquiry } from "@/lib/crm";
import { corsHeaders, requirePublicStore } from "@/lib/public-chat";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicStore(request, storeSlug);
  if ("error" in auth) return auth.error;
  const body = await readJson(request);
  if (text(body.hp_field)) return Response.json({ error: "widget_unavailable" }, { status: 400, headers: corsHeaders(auth.origin) });
  const message = text(body.message);
  if (!message) return Response.json({ error: "Write a message." }, { status: 400, headers: corsHeaders(auth.origin) });
  const inquiry = await createInquiry({
    storeId: auth.storeId,
    channel: "WEB_FORM",
    category: text(body.category) || "GENERAL",
    subject: text(body.subject) || "Website message",
    body: message,
    contactName: text(body.contact_name) || null,
    email: text(body.email) || null,
    phone: text(body.phone) || null,
    preferredContact: text(body.preferred_contact) || null,
    idempotencyKey: request.headers.get("idempotency-key"),
  });
  return Response.json({ inquiryRef: inquiry.inquiry_number }, { status: 201, headers: corsHeaders(auth.origin) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
