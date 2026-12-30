// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";
import { loadPublicStoreProfile } from "@/lib/store-profile";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  await ensureStoreReady();
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return Response.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
  }
  const profile = await loadPublicStoreProfile(storeSlug);
  if (!profile) return Response.json({ error: "Store not found." }, { status: 404 });
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const cleaned = query.replace(/[%_]/g, "").trim();
  const results = cleaned
    ? await sql<{
      title: string;
      author: string | null;
      isbn: string | null;
      condition: string | null;
      retail_price_cents: number | null;
      in_stock: boolean;
    }>(
      `select title, author, isbn, condition, retail_price_cents, in_stock
         from app_private.public_catalog_search($1, $2)`,
      [storeSlug, cleaned.slice(0, 80)],
    )
    : [];
  return Response.json(
    { query, results },
    { headers: { "cache-control": "private, no-store" } },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
