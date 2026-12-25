// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withSession } from "@/lib/auth";
import { sqlOne } from "@/lib/db";
import { json } from "@/lib/http";
import { loadSquareConfig, maskSecret } from "@/lib/square";
import { loadBranding, seedStoreBranding } from "@/lib/branding";
import { loadEntitlements } from "@/lib/entitlements";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withSession(request, async (session) => {
    const stats = await sqlOne<{ titles: string; units: string; retail: string; online: string; samples: string }>(
      `select count(*)::text as titles,
              coalesce(sum(qty_on_hand),0)::text as units,
              coalesce(sum(qty_on_hand * coalesce(retail_price_cents,0)),0)::text as retail,
              coalesce(sum(case when online_eligible and qty_on_hand > 0 then 1 else 0 end),0)::text as online,
              coalesce(sum(case when is_sample then 1 else 0 end),0)::text as samples
       from catalog_items where store_id = $1 and archived_at is null`,
      [session.store.id],
    );
    const settings = await sqlOne<{ sample_cleared: boolean }>(`select sample_cleared from store_settings where store_id = $1`, [session.store.id]);
    const square = await loadSquareConfig(session.store.id);
    await seedStoreBranding(session.store.id, session.store.display_name, session.store.address);
    const branding = await loadBranding(session.store.id);
    const entitlements = await loadEntitlements(session.store.id);
    const delist = await sqlOne<{ n: string }>(
      `select count(*)::text as n from catalog_items where store_id = $1 and online_status = 'DELIST_REQUIRED'`,
      [session.store.id],
    );
    return json({
      viewer: { name: session.identity.name || "Signed in", simulated: session.identity.simulated, stage: session.identity.stage },
      role: session.role,
      store: session.store,
      stores: session.stores,
      stats: {
        titles: Number(stats?.titles ?? 0),
        units: Number(stats?.units ?? 0),
        retailCents: Number(stats?.retail ?? 0),
        online: Number(stats?.online ?? 0),
        samples: Number(stats?.samples ?? 0),
        delist: Number(delist?.n ?? 0),
      },
      sampleCleared: settings?.sample_cleared ?? false,
      branding: branding ? {
        display_name: branding.display_name,
        tagline: branding.tagline,
        primary_hex: branding.primary_hex,
        accent_hex: branding.accent_hex,
        surface_hex: branding.surface_hex,
        ink_hex: branding.ink_hex,
        white_label_tier: entitlements.whiteLabelEnabled ? "PRO" : "STANDARD",
        hide_powered_by: branding.hide_powered_by,
        receipt_footer: branding.receipt_footer,
        logo_url: branding.logo_storage_key ? `/api/public/${session.store.slug}/logo` : null,
        show_powered_by: entitlements.showPoweredByBadge || !branding.hide_powered_by,
      } : null,
      square: {
        connected: Boolean(square.accessToken && square.locationId),
        locationId: square.locationId,
        locationName: square.locationName,
        tokenHint: maskSecret(square.accessToken),
        environment: square.environment,
      },
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
