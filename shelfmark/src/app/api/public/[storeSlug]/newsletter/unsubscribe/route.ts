// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { ensureStoreReady } from "@/lib/seed";
import { unsubscribeByToken, unsubscribePage, withPublicNewsletterStore } from "@/lib/newsletter";
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
  });
}

async function tokenFrom(request: Request): Promise<string> {
  const url = new URL(request.url);
  const query = url.searchParams.get("token") ?? "";
  if (query) return query;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => ({})) as { token?: string };
    return typeof body.token === "string" ? body.token : "";
  }
  const form = await request.formData().catch(() => null);
  const value = form?.get("token");
  return typeof value === "string" ? value : "";
}

async function handle(request: Request, storeSlug: string): Promise<Response> {
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return html(unsubscribePage("Newsletter", "", "Too many requests. Try again in a minute."), 429);
  }
  await ensureStoreReady();
  const token = await tokenFrom(request);
  const page = await withPublicNewsletterStore(storeSlug, async (store) => {
    if (!token || token === "preview") {
      return unsubscribePage(
        store.display_name,
        store.address,
        "This preview link is a sample. The sent newsletter includes each reader's own unsubscribe link.",
      );
    }
    const row = await unsubscribeByToken(store.id, token);
    if (!row) {
      return unsubscribePage(store.display_name, store.address, "That unsubscribe link is not valid.");
    }
    return unsubscribePage(
      store.display_name,
      store.address,
      `You're unsubscribed from ${store.display_name}'s newsletter.`,
    );
  });
  if (!page) return html(unsubscribePage("Newsletter", "", "Store not found."), 404);
  return html(page);
}

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return handle(request, storeSlug);
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return handle(request, storeSlug);
}
