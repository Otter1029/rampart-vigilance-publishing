// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { loadPublicBrandingBySlug, poweredByHref, showPoweredBy } from "@/lib/branding";
import { loadPublicPartnerLinks } from "@/lib/partner-links";
import { embedCorsHeaders, embedPreflight, requirePublicEmbed } from "@/lib/embed-public";
import { embedOrigin } from "@/lib/embed-origin";
import { buttonTextColor } from "@/lib/theme-contrast";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return embedPreflight(request, storeSlug);
}

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const branding = await loadPublicBrandingBySlug(storeSlug);
  if (!branding) {
    return Response.json({ error: "widget_unavailable" }, { status: 404, headers: embedCorsHeaders(auth.origin, false) });
  }
  const origin = embedOrigin(request);
  const partners = await loadPublicPartnerLinks(branding.store_id);
  return Response.json(
    {
      storeSlug,
      displayName: branding.display_name,
      bookshopOrgUrl: partners.bookshopOrgUrl,
      libroFmUrl: partners.libroFmUrl,
      tagline: branding.tagline,
      logoUrl: branding.logo_storage_key ? `${origin}/api/public/${encodeURIComponent(storeSlug)}/logo` : null,
      primary: branding.primary_hex,
      accent: branding.accent_hex,
      surface: branding.surface_hex,
      ink: branding.ink_hex,
      buttonText: buttonTextColor(branding.primary_hex, branding.ink_hex),
      hidePoweredBy: !showPoweredBy(branding),
      showPoweredBy: showPoweredBy(branding),
      poweredByUrl: poweredByHref(storeSlug),
      whiteLabelTier: branding.white_label_tier,
      cssVars: {
        "--cb-brand-primary": branding.primary_hex,
        "--cb-brand-accent": branding.accent_hex,
        "--cb-brand-surface": branding.surface_hex,
        "--cb-brand-ink": branding.ink_hex,
      },
    },
    { headers: embedCorsHeaders(auth.origin, true) },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
