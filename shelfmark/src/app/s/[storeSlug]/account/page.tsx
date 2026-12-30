// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { CustomerAccount } from "@/components/CustomerAccount";
import { StorefrontHero } from "@/components/StorefrontHero";
import { brandCssText, loadPublicBrandingBySlug } from "@/lib/branding";
import { ensureStoreReady } from "@/lib/seed";
import { loadPublicStoreProfile } from "@/lib/store-profile";

export default async function AccountPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  await ensureStoreReady();
  const branding = await loadPublicBrandingBySlug(storeSlug);
  const profile = await loadPublicStoreProfile(storeSlug);
  return (
    <>
      {branding ? <style dangerouslySetInnerHTML={{ __html: brandCssText(branding) }} /> : null}
      {profile ? (
        <div className="public-store account-hero-wrap">
          <StorefrontHero
            slug={profile.slug}
            displayName={profile.display_name}
            uploadedLogoUrl={profile.logo_url}
            tagline={profile.tagline}
            eyebrow="Reader account"
          />
        </div>
      ) : null}
      <CustomerAccount storeSlug={storeSlug} />
    </>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
