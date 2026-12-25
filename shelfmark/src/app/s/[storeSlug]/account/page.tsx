// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { CustomerAccount } from "@/components/CustomerAccount";
import { brandCssText, loadPublicBrandingBySlug } from "@/lib/branding";
import { ensureStoreReady } from "@/lib/seed";

export default async function AccountPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  await ensureStoreReady();
  const branding = await loadPublicBrandingBySlug(storeSlug);
  return (
    <>
      {branding ? <style dangerouslySetInnerHTML={{ __html: brandCssText(branding) }} /> : null}
      <CustomerAccount storeSlug={storeSlug} />
    </>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
