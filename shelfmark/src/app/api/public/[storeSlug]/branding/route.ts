// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { loadPublicBrandingBySlug, poweredByHref, showPoweredBy } from "@/lib/branding";
import { storeSlugFromHost } from "@/lib/custom-domains";
import { ensureStoreReady } from "@/lib/seed";
import { buttonTextColor } from "@/lib/theme-contrast";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const params = await context.params;
  await ensureStoreReady();
  const hostSlug = await storeSlugFromHost(request.headers.get("host"));
  const storeSlug = hostSlug || params.storeSlug;
  const branding = await loadPublicBrandingBySlug(storeSlug);
  if (!branding) return Response.json({ error: "Store not found." }, { status: 404 });
  return Response.json(
    {
      storeSlug: branding.slug,
      displayName: branding.display_name,
      tagline: branding.tagline,
      address: branding.address,
      email: branding.public_email,
      coffeeBarLive: branding.coffee_bar_live,
      logoUrl: branding.logo_storage_key ? `/api/public/${encodeURIComponent(branding.slug)}/logo` : null,
      primary: branding.primary_hex,
      accent: branding.accent_hex,
      surface: branding.surface_hex,
      ink: branding.ink_hex,
      buttonText: buttonTextColor(branding.primary_hex, branding.ink_hex),
      receiptFooter: branding.receipt_footer,
      showPoweredBy: showPoweredBy(branding),
      poweredByUrl: poweredByHref(branding.slug),
      whiteLabelTier: branding.white_label_tier,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
