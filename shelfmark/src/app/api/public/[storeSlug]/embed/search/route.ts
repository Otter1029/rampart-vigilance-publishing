// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { searchStoreInventory } from "@/lib/chat-engine";
import { embedCorsHeaders, embedPreflight, requirePublicEmbed } from "@/lib/embed-public";
import { listChannels } from "@/lib/channels";
import { loadPublicPartnerLinks, searchOutOfStock } from "@/lib/partner-links";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return embedPreflight(request, storeSlug);
}

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const hits = query ? await searchStoreInventory(auth.storeId, query) : [];
  const channels = await listChannels(auth.storeId, true);
  const partners = await loadPublicPartnerLinks(auth.storeId);
  const missing = query ? await searchOutOfStock(auth.storeId, query) : [];
  return Response.json(
    {
      query,
      results: hits.filter((hit) => hit.availability === "ON_SHELF"),
      outOfStock: missing.map((hit) => ({
        catalogItemId: hit.catalog_item_id,
        title: hit.title,
        author: hit.author,
        isbn13: hit.isbn_13,
        availability: "OUT_OF_STOCK",
      })),
      channels: channels.map((channel) => ({ label: channel.label, url: channel.url })),
      bookshopOrgUrl: partners.bookshopOrgUrl,
      libroFmUrl: partners.libroFmUrl,
    },
    { headers: embedCorsHeaders(auth.origin, true) },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
