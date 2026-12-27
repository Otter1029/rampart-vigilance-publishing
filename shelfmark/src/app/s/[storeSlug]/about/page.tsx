// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { PublicStoreAbout } from "@/components/PublicStorePages";
import { brandCssText } from "@/lib/branding";
import { ensureStoreReady } from "@/lib/seed";
import { loadPublicStoreProfile } from "@/lib/store-profile";

export const dynamic = "force-dynamic";

export default async function StoreAboutPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  await ensureStoreReady();
  const profile = await loadPublicStoreProfile(storeSlug);
  if (!profile) {
    return (
      <main className="public-store">
        <h1>Store not found</h1>
        <p>That bookstore page is not available.</p>
      </main>
    );
  }
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: brandCssText(profile) }} />
      <PublicStoreAbout profile={profile} />
    </>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
