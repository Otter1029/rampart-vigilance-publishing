// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listPublicChannelsBySlug } from "@/lib/channels";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  await ensureStoreReady();
  const channels = await listPublicChannelsBySlug(storeSlug);
  return Response.json(
    { channels: channels.map((channel) => ({ kind: channel.kind, label: channel.label, url: channel.url })) },
    { headers: { "cache-control": "private, no-store" } },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
