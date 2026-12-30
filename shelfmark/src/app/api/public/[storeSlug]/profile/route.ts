// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { allowPublicRequest, clientIp } from "@/lib/rate-limit";
import { loadPublicStoreProfile, publicHoursLines } from "@/lib/store-profile";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  await ensureStoreReady();
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return Response.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
  }
  const profile = await loadPublicStoreProfile(storeSlug);
  if (!profile) return Response.json({ error: "Store not found." }, { status: 404 });
  return Response.json(
    {
      slug: profile.slug,
      displayName: profile.display_name,
      tagline: profile.tagline,
      about: profile.about_text,
      address: profile.address,
      phone: profile.public_phone,
      email: profile.public_email,
      hours: publicHoursLines(profile),
      logoUrl: profile.logo_url,
      social: profile.social,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
