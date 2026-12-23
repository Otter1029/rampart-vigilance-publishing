// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql } from "@/lib/db";
import { json } from "@/lib/http";
import { loadBranding, seedStoreBranding } from "@/lib/branding";
import { removeLogo, storeLogo } from "@/lib/logo-store";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change the store logo." }, 403);
  await seedStoreBranding(session.storeId, session.displayName, session.address);
  const form = await request.formData().catch(() => null);
  const file = form?.get("logo") ?? form?.get("photo");
  if (!(file instanceof File)) return json({ error: "Choose a PNG, JPEG, or WebP logo." }, 400);
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const stored = await storeLogo(bytes);
    const current = await loadBranding(session.storeId);
    await sql(
      `update store_branding
          set logo_storage_key = $2, logo_mime = $3, updated_by = $4, updated_at = now()
        where store_id = $1`,
      [session.storeId, stored.key, stored.contentType, session.userSub],
    );
    await removeLogo(current?.logo_storage_key);
    return json({ ok: true, logo_url: `/api/public/${session.storeSlug}/logo`, logo_mime: stored.contentType });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not save that logo." }, 400);
  }
}

export async function DELETE(request: Request) {
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can remove the store logo." }, 403);
  const current = await loadBranding(session.storeId);
  await sql(
    `update store_branding set logo_storage_key = null, logo_mime = null, updated_by = $2, updated_at = now() where store_id = $1`,
    [session.storeId, session.userSub],
  );
  await removeLogo(current?.logo_storage_key);
  return json({ ok: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
