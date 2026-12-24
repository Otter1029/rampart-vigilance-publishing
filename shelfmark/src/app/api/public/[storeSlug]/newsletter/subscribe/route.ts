// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { ensureStoreReady } from "@/lib/seed";
import { readJson, text } from "@/lib/http";
import { addSubscriber, normalizeNewsletterEmail } from "@/lib/newsletter";
import { corsHeaders } from "@/lib/public-chat";
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";
import { withPublicNewsletterStore } from "@/lib/newsletter";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const origin = request.headers.get("origin");
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { ...corsHeaders(origin), "retry-after": "60" } });
  }
  await ensureStoreReady();
  const body = await readJson(request);
  if (text(body.hp_field)) {
    return Response.json({ error: "Could not join the newsletter." }, { status: 400, headers: corsHeaders(origin) });
  }
  const email = normalizeNewsletterEmail(body.email);
  if (!email) {
    return Response.json({ error: "Enter a valid email address." }, { status: 400, headers: corsHeaders(origin) });
  }
  try {
    const result = await withPublicNewsletterStore(storeSlug, async (store) => {
      return addSubscriber({
        storeId: store.id,
        email,
        name: body.name,
        source: "STOREFRONT",
        allowResubscribe: false,
      });
    });
    if (!result) return Response.json({ error: "Store not found." }, { status: 404, headers: corsHeaders(origin) });
    return Response.json({
      ok: true,
      message: "You're on the newsletter list.",
      status: "SUBSCRIBED",
    }, { status: result.created ? 201 : 200, headers: corsHeaders(origin) });
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number((error as { status: number }).status) : 400;
    return Response.json({ error: error instanceof Error ? error.message : "Could not join the newsletter." }, { status, headers: corsHeaders(origin) });
  }
}
