// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const FLAGSHIP_STORE_SLUG = "the-printed-page-ingram";

export type StoreVisualBranding = {
  logoLightUrl: string;
  logoDarkUrl: string;
  heroBannerUrl: string;
  tagline: string;
  monogram: boolean;
};

export function storeVisualBranding(
  slug: string,
  options?: { uploadedLogoUrl?: string | null; tagline?: string | null },
): StoreVisualBranding {
  if (slug === FLAGSHIP_STORE_SLUG) {
    return {
      logoLightUrl: "/images/tpp-logo-white.png",
      logoDarkUrl: "/images/tpp-logo-green.png",
      heroBannerUrl: "/images/tpp-storefront-banner.jpg",
      tagline: "Where Stories Reside",
      monogram: false,
    };
  }
  const uploaded = options?.uploadedLogoUrl?.trim() || "";
  return {
    logoLightUrl: uploaded || "/images/cypressbound-logo.svg",
    logoDarkUrl: uploaded || "/images/cypressbound-logo.svg",
    heroBannerUrl: "/images/cypressbound-hero-banner.jpg",
    tagline: options?.tagline?.trim() || "Independent bookstore",
    monogram: !uploaded,
  };
}
