// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";
import { assertThemeSafe, loadBranding, normalizeHex, seedStoreBranding, DEFAULT_BRANDING } from "@/lib/branding";
import { evaluateThemeContrast } from "@/lib/theme-contrast";
import { loadEntitlements } from "@/lib/entitlements";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaffStore(request, false, async (session) => {
    await seedStoreBranding(session.storeId, session.displayName, session.address);
    const branding = await loadBranding(session.storeId);
    if (!branding) return json({ error: "Branding is not ready for this store." }, 404);
    const entitlements = await loadEntitlements(session.storeId);
    const contrast = evaluateThemeContrast(branding);
    const whiteLabelTier = entitlements.whiteLabelEnabled ? "PRO" : "STANDARD";
    return json({
      branding: {
        ...branding,
        white_label_tier: whiteLabelTier,
        has_logo: Boolean(branding.logo_storage_key),
        logo_url: branding.logo_storage_key ? `/api/public/${session.storeSlug}/logo` : null,
        show_powered_by: entitlements.showPoweredByBadge || !branding.hide_powered_by,
      },
      entitlements,
      contrast,
    });
  });
}

export async function PUT(request: Request) {
    return withStaffStore(request, true, async (session) => {
    if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change store branding." }, 403);
    const body = await readJson(request);
    await seedStoreBranding(session.storeId, session.displayName, session.address);
    const current = await loadBranding(session.storeId);
    if (!current) return json({ error: "Branding is not ready for this store." }, 404);

    const displayName = text(body.display_name) || current.display_name;
    const tagline = body.tagline === undefined ? current.tagline : text(body.tagline) || null;
    const receiptFooter = body.receipt_footer === undefined ? current.receipt_footer : text(body.receipt_footer) || null;
    const primary = normalizeHex(text(body.primary_hex) || current.primary_hex, DEFAULT_BRANDING.primary_hex);
    const accent = normalizeHex(text(body.accent_hex) || current.accent_hex, DEFAULT_BRANDING.accent_hex);
    const surface = normalizeHex(text(body.surface_hex) || current.surface_hex, DEFAULT_BRANDING.surface_hex);
    const ink = normalizeHex(text(body.ink_hex) || current.ink_hex, DEFAULT_BRANDING.ink_hex);
    if (!primary || !accent || !surface || !ink) return json({ error: "Use 6-digit hex colors such as #173B2D." }, 400);

    const entitlements = await loadEntitlements(session.storeId);
    const requestedTier = body.white_label_tier ?? body.plan_tier;
    if (requestedTier !== undefined) {
      const next = text(requestedTier).toUpperCase();
      if (next && next !== current.white_label_tier) {
        return json({
          error: "White-label plan changes are handled by billing.",
          code: "PLAN_TIER_READ_ONLY",
        }, 403);
      }
    }

    const hide = body.hide_powered_by === undefined ? current.hide_powered_by : body.hide_powered_by === true;
    if (hide && !entitlements.whiteLabelEnabled) {
      return json({ error: "Hiding the CypressBound referral pill needs the PRO white-label plan.", code: "PRO_TIER_REQUIRED" }, 403);
    }
    const storedTier = hide && entitlements.whiteLabelEnabled ? "PRO" : current.white_label_tier;

    try {
      const contrast = assertThemeSafe({ primary_hex: primary, surface_hex: surface, ink_hex: ink });
      await sql(
        `update store_branding
            set display_name = $2,
                tagline = $3,
                primary_hex = $4,
                accent_hex = $5,
                surface_hex = $6,
                ink_hex = $7,
                white_label_tier = $8,
                hide_powered_by = $9,
                receipt_footer = $10,
                updated_by = $11,
                updated_at = now()
          where store_id = $1`,
        [session.storeId, displayName, tagline, primary, accent, surface, ink, storedTier, hide && entitlements.whiteLabelEnabled, receiptFooter, session.userSub],
      );
      const branding = await loadBranding(session.storeId);
      return json({ ok: true, branding, contrast });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Those colors are not high-contrast and readable." }, 400);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
