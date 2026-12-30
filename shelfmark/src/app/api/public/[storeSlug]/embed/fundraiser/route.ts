// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { fundraiserAndLoyaltyInfo, publicConfig } from "@/lib/chat-engine";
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
  const [config, info, channels] = await Promise.all([
    publicConfig(auth.storeId),
    fundraiserAndLoyaltyInfo(auth.storeId),
    listChannels(auth.storeId, true),
  ]);
  const campaign = info.fundraisers[0] ?? null;
  return Response.json(
    {
      storeName: config.storeName,
      coffeeBarLive: config.coffeeBarLive === true,
      coffeeNote: config.coffeeBarLive
        ? "The coffee bar is open."
        : "The coffee bar is not open yet. Community gifts support the build-out.",
      fundraiser: campaign,
      channels: channels.map((channel) => ({ label: channel.label, url: channel.url })),
    },
    { headers: embedCorsHeaders(auth.origin, true) },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
