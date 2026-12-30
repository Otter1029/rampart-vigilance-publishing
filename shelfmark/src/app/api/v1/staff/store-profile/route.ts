// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { seedStoreBranding } from "@/lib/branding";
import { composeAddress, hoursText } from "@/lib/store-setup";
import { parseWeekHours, publicHttpsUrl, SOCIAL_KEYS } from "@/lib/store-profile";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanPhone(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 40 || !/^[0-9+().\-\s]+$/.test(trimmed)) {
    throw new Error("Use a public phone number with digits and common punctuation.");
  }
  return trimmed;
}

function cleanEmail(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.length > 120 || !EMAIL.test(trimmed)) throw new Error("Use a public email address.");
  return trimmed;
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    await seedStoreBranding(session.storeId, session.displayName, session.address);
    const store = await sqlOne<{
      display_name: string;
      slug: string;
      address: string;
      street_address: string | null;
      unit: string | null;
      city: string | null;
      region: string | null;
      postal_code: string | null;
      public_phone: string | null;
      public_email: string | null;
      hours_text: string | null;
      hours_json: unknown;
    }>(
      `select display_name, slug, address, street_address, unit, city, region, postal_code,
              public_phone, public_email, hours_text, hours_json
         from stores where id = $1`,
      [session.storeId],
    );
    const branding = await sqlOne<{
      tagline: string | null;
      about_text: string | null;
      logo_storage_key: string | null;
      website_url: string | null;
      instagram_url: string | null;
      facebook_url: string | null;
      x_url: string | null;
      tiktok_url: string | null;
    }>(
      `select tagline, about_text, logo_storage_key, website_url, instagram_url, facebook_url, x_url, tiktok_url
         from store_branding where store_id = $1`,
      [session.storeId],
    );
    return json({
      canWrite: canApprove(session.role),
      profile: {
        displayName: store?.display_name ?? session.displayName,
        slug: store?.slug ?? session.storeSlug,
        tagline: branding?.tagline ?? "",
        about: branding?.about_text ?? "",
        street: store?.street_address ?? "",
        unit: store?.unit ?? "",
        city: store?.city ?? "",
        region: store?.region ?? "",
        postal: store?.postal_code ?? "",
        address: store?.address ?? session.address,
        phone: store?.public_phone ?? "",
        email: store?.public_email ?? "",
        hoursText: store?.hours_text ?? "",
        week: parseWeekHours(store?.hours_json) ,
        website: branding?.website_url ?? "",
        instagram: branding?.instagram_url ?? "",
        facebook: branding?.facebook_url ?? "",
        x: branding?.x_url ?? "",
        tiktok: branding?.tiktok_url ?? "",
        logoUrl: branding?.logo_storage_key ? `/api/public/${session.storeSlug}/logo` : null,
        aboutPath: `/s/${session.storeSlug}/about`,
      },
    });
  });
}

export async function PUT(request: Request) {
  return withStaffStore(request, true, async (session) => {
    if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change the store profile." }, 403);
    const body = await readJson(request);
    await seedStoreBranding(session.storeId, session.displayName, session.address);
    try {
      const tagline = text(body.tagline).slice(0, 160);
      const about = text(body.about).slice(0, 4000);
      const street = text(body.street);
      const city = text(body.city);
      const region = text(body.region);
      const postal = text(body.postal);
      const unit = text(body.unit);
      if (!street || !city || !region || !postal) {
        return json({ error: "Street, city, state, and ZIP are required." }, 400);
      }
      const phone = cleanPhone(text(body.phone));
      const email = cleanEmail(text(body.email));
      const week = body.week === undefined ? null : parseWeekHours(body.week);
      if (body.week !== undefined && !week) return json({ error: "Set each day as open or closed, with times like 10:00." }, 400);
      const social: Record<string, string | null> = {};
      for (const key of SOCIAL_KEYS) {
        social[key] = publicHttpsUrl(body[key]);
      }
      const address = composeAddress({ street, unit, city, region, postal });
      await sql(
        `update stores set
           address = $2, street_address = $3, unit = nullif($4, ''), city = $5, region = $6, postal_code = $7,
           public_phone = $8, public_email = $9,
           hours_json = coalesce($10::jsonb, hours_json),
           hours_text = coalesce($11, hours_text),
           updated_at = now()
         where id = $1`,
        [
          session.storeId,
          address,
          street,
          unit,
          city,
          region,
          postal,
          phone,
          email,
          week ? JSON.stringify(week) : null,
          week ? hoursText(week) : null,
        ],
      );
      await sql(
        `update store_branding set
           tagline = nullif($2, ''),
           about_text = nullif($3, ''),
           website_url = $4,
           instagram_url = $5,
           facebook_url = $6,
           x_url = $7,
           tiktok_url = $8,
           updated_by = $9,
           updated_at = now()
         where store_id = $1`,
        [
          session.storeId,
          tagline,
          about,
          social.website,
          social.instagram,
          social.facebook,
          social.x,
          social.tiktok,
          session.userSub,
        ],
      );
      return json({ ok: true });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save the store profile." }, 400);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
