// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadPublicBrandingBySlug } from "@/lib/branding";
import { logoImageHeaders, logoRoot, safeLogoKey } from "@/lib/logo-store";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  await ensureStoreReady();
  const branding = await loadPublicBrandingBySlug(storeSlug);
  const key = safeLogoKey(branding?.logo_storage_key);
  if (!key) return new Response("Not found", { status: 404, headers: logoImageHeaders });
  const bytes = await readFile(path.join(logoRoot(), key)).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404, headers: logoImageHeaders });
  return new Response(bytes, {
    status: 200,
    headers: { ...logoImageHeaders, "content-type": branding?.logo_mime || "image/png" },
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
