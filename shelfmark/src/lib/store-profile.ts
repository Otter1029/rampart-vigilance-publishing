// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "./db";
import { DAY_KEYS, defaultWeekHours, hoursText, type WeekHours } from "./store-setup";

export const SOCIAL_KEYS = ["website", "instagram", "facebook", "x", "tiktok"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export type PublicSocialLinks = Record<SocialKey, string | null>;

export type PublicStoreProfile = {
  slug: string;
  display_name: string;
  tagline: string | null;
  about_text: string | null;
  address: string;
  public_phone: string | null;
  public_email: string | null;
  hours_text: string | null;
  hours: WeekHours | null;
  logo_url: string | null;
  primary_hex: string;
  accent_hex: string;
  surface_hex: string;
  ink_hex: string;
  social: PublicSocialLinks;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function publicHttpsUrl(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new Error("Use a full https:// link.");
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lowered = trimmed.toLowerCase();
  if (lowered.startsWith("javascript:") || lowered.startsWith("data:") || lowered.startsWith("vbscript:")) {
    throw new Error("Use a full https:// link.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Use a full https:// link.");
  }
  if (parsed.protocol !== "https:") throw new Error("Use a full https:// link.");
  if (parsed.username || parsed.password) throw new Error("Use a full https:// link.");
  if (!parsed.hostname || parsed.hostname.includes(" ")) throw new Error("Use a full https:// link.");
  return parsed.toString();
}

export function safePublicHttpsUrl(value: string | null | undefined): string | null {
  try {
    return publicHttpsUrl(value ?? null);
  } catch {
    return null;
  }
}

export function parseWeekHours(value: unknown): WeekHours | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const week = defaultWeekHours();
  for (const day of DAY_KEYS) {
    const row = source[day];
    if (!row || typeof row !== "object") return null;
    const item = row as Record<string, unknown>;
    const open = item.open === true;
    const start = typeof item.start === "string" ? item.start : "";
    const end = typeof item.end === "string" ? item.end : "";
    if (open && (!TIME.test(start) || !TIME.test(end))) return null;
    week[day] = { open, start: TIME.test(start) ? start : "10:00", end: TIME.test(end) ? end : "17:00" };
  }
  return week;
}

export function publicHoursLines(profile: Pick<PublicStoreProfile, "hours" | "hours_text">): string[] {
  if (profile.hours) {
    return hoursText(profile.hours).split(". ").filter(Boolean);
  }
  const text = (profile.hours_text ?? "").trim();
  return text ? [text] : [];
}

function asWeek(value: unknown): WeekHours | null {
  if (!value) return null;
  if (typeof value === "string") {
    try {
      return parseWeekHours(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return parseWeekHours(value);
}

export async function loadPublicStoreProfile(storeSlug: string): Promise<PublicStoreProfile | null> {
  const row = await sqlOne<{
    slug: string;
    display_name: string;
    tagline: string | null;
    about_text: string | null;
    address: string;
    public_phone: string | null;
    public_email: string | null;
    hours_text: string | null;
    hours_json: unknown;
    logo_storage_key: string | null;
    primary_hex: string;
    accent_hex: string;
    surface_hex: string;
    ink_hex: string;
    website_url: string | null;
    instagram_url: string | null;
    facebook_url: string | null;
    x_url: string | null;
    tiktok_url: string | null;
  }>(
    `select s.slug,
            coalesce(b.display_name, s.display_name) as display_name,
            b.tagline,
            b.about_text,
            s.address,
            s.public_phone,
            s.public_email,
            s.hours_text,
            s.hours_json,
            b.logo_storage_key,
            coalesce(b.primary_hex, '#173B2D') as primary_hex,
            coalesce(b.accent_hex, '#C59B27') as accent_hex,
            coalesce(b.surface_hex, '#F6F2E8') as surface_hex,
            coalesce(b.ink_hex, '#18221D') as ink_hex,
            b.website_url,
            b.instagram_url,
            b.facebook_url,
            b.x_url,
            b.tiktok_url
       from stores s
       left join store_branding b on b.store_id = s.id
      where s.slug = $1
        and s.closed_at is null`,
    [storeSlug],
  );
  if (!row) return null;
  return {
    slug: row.slug,
    display_name: row.display_name,
    tagline: row.tagline,
    about_text: row.about_text,
    address: row.address,
    public_phone: row.public_phone,
    public_email: row.public_email,
    hours_text: row.hours_text,
    hours: asWeek(row.hours_json),
    logo_url: row.logo_storage_key ? `/api/public/${encodeURIComponent(row.slug)}/logo` : null,
    primary_hex: row.primary_hex,
    accent_hex: row.accent_hex,
    surface_hex: row.surface_hex,
    ink_hex: row.ink_hex,
    social: {
      website: safePublicHttpsUrl(row.website_url),
      instagram: safePublicHttpsUrl(row.instagram_url),
      facebook: safePublicHttpsUrl(row.facebook_url),
      x: safePublicHttpsUrl(row.x_url),
      tiktok: safePublicHttpsUrl(row.tiktok_url),
    },
  };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
