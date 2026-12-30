// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listChannels } from "@/lib/channels";
import { embedCorsHeaders, embedPreflight, requirePublicEmbed } from "@/lib/embed-public";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return embedPreflight(request, storeSlug);
}

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const channels = await listChannels(auth.storeId, true);
  return Response.json(
    { channels: channels.map((channel) => ({ label: channel.label, url: channel.url })) },
    { headers: embedCorsHeaders(auth.origin, true) },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
