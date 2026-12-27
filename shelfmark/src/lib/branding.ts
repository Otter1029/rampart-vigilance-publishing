// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { evaluateThemeContrast, isHexColor } from "./theme-contrast";

export type StoreBranding = {
  store_id: string;
  display_name: string;
  tagline: string | null;
  logo_storage_key: string | null;
  logo_mime: string | null;
  primary_hex: string;
  accent_hex: string;
  surface_hex: string;
  ink_hex: string;
  white_label_tier: "STANDARD" | "PRO";
  hide_powered_by: boolean;
  receipt_footer: string | null;
};

export const DEFAULT_BRANDING = {
  primary_hex: "#173B2D",
  accent_hex: "#C59B27",
  surface_hex: "#F6F2E8",
  ink_hex: "#18221D",
  white_label_tier: "STANDARD" as const,
  hide_powered_by: false,
};

export function brandCssText(branding: Pick<StoreBranding, "primary_hex" | "accent_hex" | "surface_hex" | "ink_hex">): string {
  return `:root{--cb-brand-primary:${branding.primary_hex};--cb-brand-accent:${branding.accent_hex};--cb-brand-surface:${branding.surface_hex};--cb-brand-ink:${branding.ink_hex};--forest:var(--cb-brand-primary);--gold:var(--cb-brand-accent);--paper:var(--cb-brand-surface);--ink:var(--cb-brand-ink);}`;
}

export function showPoweredBy(branding: Pick<StoreBranding, "white_label_tier" | "hide_powered_by">): boolean {
  return !(branding.white_label_tier === "PRO" && branding.hide_powered_by);
}

export function poweredByHref(storeSlug: string): string {
  return `https://cypressbound.com?ref=${encodeURIComponent(storeSlug)}`;
}

export async function seedStoreBranding(
  storeId: string,
  displayName: string,
  receiptFooter: string,
  run: {
    one: <T>(text: string, params?: unknown[]) => Promise<T | null>;
    exec: (text: string, params?: unknown[]) => Promise<unknown>;
  } = {
    one: (text, params = []) => sqlOne(text, params),
    exec: (text, params = []) => sql(text, params),
  },
  theme?: { primary_hex?: string; accent_hex?: string; surface_hex?: string; ink_hex?: string; tagline?: string | null },
): Promise<void> {
  const existing = await run.one<{ store_id: string }>(`select store_id from store_branding where store_id = $1`, [storeId]);
  if (existing) return;
  await run.exec(
    `insert into store_branding (store_id, display_name, tagline, primary_hex, accent_hex, surface_hex, ink_hex, white_label_tier, hide_powered_by, receipt_footer)
     values ($1,$2,$3,$4,$5,$6,$7,'STANDARD',false,$8)
     on conflict (store_id) do nothing`,
    [
      storeId,
      displayName,
      theme?.tagline ?? null,
      theme?.primary_hex || "#173B2D",
      theme?.accent_hex || "#C59B27",
      theme?.surface_hex || "#F6F2E8",
      theme?.ink_hex || "#18221D",
      receiptFooter,
    ],
  );
}

export async function seedFlagshipBranding(storeId: string): Promise<void> {
  const existing = await sqlOne<{ store_id: string }>(`select store_id from store_branding where store_id = $1`, [storeId]);
  if (existing) return;
  await sql(
    `insert into store_branding (
       store_id, display_name, tagline, primary_hex, accent_hex, surface_hex, ink_hex,
       white_label_tier, hide_powered_by, receipt_footer
     ) values ($1,'The Printed Page','Independent bookstore in Ingram, TX','#173B2D','#C59B27','#F6F2E8','#18221D','STANDARD',false,$2)
     on conflict (store_id) do nothing`,
    [storeId, "610 Highway 39, Unit B, Ingram, TX 78025 · info@theprintedpage-ingram.com"],
  );
}

export async function loadBranding(storeId: string): Promise<StoreBranding | null> {
  return sqlOne<StoreBranding>(
    `select store_id, display_name, tagline, logo_storage_key, logo_mime, primary_hex, accent_hex, surface_hex, ink_hex,
            white_label_tier, hide_powered_by, receipt_footer
       from store_branding where store_id = $1`,
    [storeId],
  );
}

export async function loadPublicBrandingBySlug(storeSlug: string): Promise<(StoreBranding & { slug: string; address: string; public_email: string | null; coffee_bar_live: boolean }) | null> {
  return sqlOne(
    `select s.id as store_id, s.slug, s.address, s.public_email, s.coffee_bar_live,
            coalesce(b.display_name, s.display_name) as display_name,
            b.tagline, b.logo_storage_key, b.logo_mime,
            coalesce(b.primary_hex, '#173B2D') as primary_hex,
            coalesce(b.accent_hex, '#C59B27') as accent_hex,
            coalesce(b.surface_hex, '#F6F2E8') as surface_hex,
            coalesce(b.ink_hex, '#18221D') as ink_hex,
            coalesce(b.white_label_tier, 'STANDARD') as white_label_tier,
            coalesce(b.hide_powered_by, false) as hide_powered_by,
            b.receipt_footer
       from stores s
       left join store_branding b on b.store_id = s.id
      where s.slug = $1
        and s.closed_at is null`,
    [storeSlug],
  );
}

export function normalizeHex(value: string, fallback: string): string | null {
  const raw = value.trim();
  if (!raw) return fallback;
  const hex = raw.startsWith("#") ? raw : `#${raw}`;
  return isHexColor(hex) ? hex.toUpperCase() : null;
}

export function assertThemeSafe(input: { primary_hex: string; surface_hex: string; ink_hex: string }): ReturnType<typeof evaluateThemeContrast> {
  const report = evaluateThemeContrast(input);
  if (!report.passes) {
    throw new Error("Ink on the surface and button text on the primary color must both use high-contrast readable colors.");
  }
  return report;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
