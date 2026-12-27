// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { notFound } from "next/navigation";
import { PublicStoreAbout } from "@/components/PublicStorePages";
import { brandCssText } from "@/lib/branding";
import { ensureStoreReady } from "@/lib/seed";
import { loadPublicStoreProfile } from "@/lib/store-profile";

export const dynamic = "force-dynamic";

export default async function StoreAboutPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  await ensureStoreReady();
  const profile = await loadPublicStoreProfile(storeSlug);
  if (!profile) notFound();
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: brandCssText(profile) }} />
      <PublicStoreAbout profile={profile} />
    </>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
