// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { notFound } from "next/navigation";
import { PublicStorefront } from "@/components/PublicStorePages";
import { brandCssText, loadPublicBrandingBySlug, poweredByHref, showPoweredBy } from "@/lib/branding";
import { ensureStoreReady } from "@/lib/seed";
import { loadPublicStoreProfile } from "@/lib/store-profile";

export const dynamic = "force-dynamic";

export default async function StorefrontPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  await ensureStoreReady();
  const profile = await loadPublicStoreProfile(storeSlug);
  if (!profile) notFound();
  const branding = await loadPublicBrandingBySlug(storeSlug);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: brandCssText(profile) }} />
      <PublicStorefront
        profile={profile}
        showPoweredBy={branding ? showPoweredBy(branding) : true}
        poweredByUrl={poweredByHref(storeSlug)}
      />
    </>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
