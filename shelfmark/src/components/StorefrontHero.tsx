// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { storeVisualBranding } from "@/lib/store-branding";

export function StorefrontHero({
  slug,
  displayName,
  uploadedLogoUrl,
  tagline,
  eyebrow,
}: {
  slug: string;
  displayName: string;
  uploadedLogoUrl?: string | null;
  tagline?: string | null;
  eyebrow: string;
}) {
  const visual = storeVisualBranding(slug, { uploadedLogoUrl, tagline });
  const logoUrl = uploadedLogoUrl && visual.monogram ? uploadedLogoUrl : visual.logoLightUrl;
  return (
    <header className="storefront-hero">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="storefront-hero-photo" src={visual.heroBannerUrl} alt="" />
      <div className="storefront-hero-scrim">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="storefront-hero-logo" src={logoUrl} alt={displayName} />
        <p className="eyebrow">{eyebrow}</p>
        <h1>{displayName}</h1>
        <p className="storefront-hero-tagline">{visual.tagline}</p>
      </div>
    </header>
  );
}
