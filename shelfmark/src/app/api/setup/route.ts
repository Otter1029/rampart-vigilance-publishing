// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { normalizeHex } from "@/lib/branding";
import { storeWebAddressTaken } from "@/lib/onboarding-flagship";
import { resolveStoreWebAddress } from "@/lib/store-web-address";
import {
  composeAddress,
  defaultWeekHours,
  hoursText,
  STORE_LOOKS,
  TIME_ZONES,
  type WeekHours,
} from "@/lib/store-setup";
import { loadSetupProgress } from "@/lib/store-setup-progress";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

function ownerOnly(role: string): Response | null {
  if (role !== "OWNER") return json({ error: "Only the store owner can change store setup." }, 403);
  return null;
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = ownerOnly(session.role);
    if (blocked) return blocked;
    const progress = await loadSetupProgress(session.storeId);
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
      timezone: string;
      tax_rate_bps: number;
      hours_json: WeekHours | null;
    }>(
      `select display_name, slug, address, street_address, unit, city, region, postal_code,
              public_phone, public_email, timezone, tax_rate_bps, hours_json
         from stores where id = $1`,
      [session.storeId],
    );
    const branding = await sqlOne<{ primary_hex: string }>(
      `select primary_hex from store_branding where store_id = $1`,
      [session.storeId],
    );
    return json({
      storeId: session.storeId,
      storeSlug: session.storeSlug,
      currentStep: progress?.current_step ?? 2,
      completedSteps: progress?.completed_steps ?? [1],
      savedForLater: Boolean(progress?.saved_for_later),
      finished: Boolean(progress?.finished_at),
      details: {
        displayName: store?.display_name ?? "",
        slug: store?.slug ?? "",
        street: store?.street_address ?? "",
        unit: store?.unit ?? "",
        city: store?.city ?? "",
        region: store?.region ?? "",
        postal: store?.postal_code ?? "",
        phone: store?.public_phone ?? "",
        email: store?.public_email ?? "",
        look: STORE_LOOKS.find((look) => look.primary === branding?.primary_hex)?.id ?? "cypress",
      },
      hours: {
        timezone: store?.timezone || "America/Chicago",
        week: store?.hours_json ?? defaultWeekHours(),
        taxRate: ((store?.tax_rate_bps ?? 825) / 100).toFixed(2),
      },
    });
  });
}

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    const blocked = ownerOnly(session.role);
    if (blocked) return blocked;
    const body = await readJson(request);
    const action = text(body.action) || "save";
    await loadSetupProgress(session.storeId);

    if (action === "finish-later") {
      const step = Number(body.step);
      await sql(
        `update store_setup_progress
            set saved_for_later = true,
                current_step = case when $2 between 2 and 7 then $2 else current_step end,
                updated_at = now()
          where store_id = $1`,
        [session.storeId, Number.isFinite(step) ? step : 2],
      );
      return json({ ok: true });
    }

    if (action === "details") {
      const displayName = text(body.displayName);
      const street = text(body.street);
      const city = text(body.city);
      const region = text(body.region);
      const postal = text(body.postal);
      if (!displayName || !street || !city || !region || !postal) {
        return json({ error: "Store name, street, city, state, and ZIP are required." }, 400);
      }
      const current = await sqlOne<{ slug: string }>(`select slug from stores where id = $1`, [session.storeId]);
      const requested = text(body.slug);
      let slug = current?.slug ?? "";
      if (requested && requested !== current?.slug) {
        const resolved = await resolveStoreWebAddress({
          displayName,
          requested,
          isTaken: storeWebAddressTaken,
        });
        if ("error" in resolved) return json({ error: resolved.error }, resolved.status);
        slug = resolved.slug;
      }
      const look = STORE_LOOKS.find((item) => item.id === text(body.look)) ?? STORE_LOOKS[0];
      const address = composeAddress({ street, unit: text(body.unit), city, region, postal });
      await sql(
        `update stores set
           display_name = $2, slug = $3, address = $4, street_address = $5, unit = nullif($6, ''),
           city = $7, region = $8, postal_code = $9, public_phone = nullif($10, ''),
           public_email = nullif($11, ''), square_location_name = $2, updated_at = now()
         where id = $1`,
        [session.storeId, displayName, slug, address, street, text(body.unit), city, region, postal, text(body.phone), text(body.email)],
      );
      await sql(
        `update store_branding set display_name = $2, primary_hex = $3, accent_hex = $4, surface_hex = $5, ink_hex = $6
          where store_id = $1`,
        [session.storeId, displayName, normalizeHex(look.primary, look.primary), normalizeHex(look.accent, look.accent), normalizeHex(look.surface, look.surface), normalizeHex(look.ink, look.ink)],
      );
      await sql(
        `update store_setup_progress
            set current_step = 3,
                completed_steps = (select array(select distinct unnest(completed_steps || ARRAY[1,2]))),
                saved_for_later = false,
                updated_at = now()
          where store_id = $1`,
        [session.storeId],
      );
      return json({ ok: true, nextStep: 3 });
    }

    if (action === "hours") {
      const timezone = text(body.timezone);
      if (!TIME_ZONES.some((zone) => zone.id === timezone)) {
        return json({ error: "Choose a time zone." }, 400);
      }
      const tax = Number(body.taxRate);
      if (!Number.isFinite(tax) || tax < 0 || tax > 20) {
        return json({ error: "Enter a sales tax rate from 0 to 20." }, 400);
      }
      const week = body.week as WeekHours | undefined;
      if (!week) return json({ error: "Set the store hours." }, 400);
      await sql(
        `update stores set timezone = $2, tax_rate_bps = $3, hours_json = $4::jsonb, hours_text = $5, updated_at = now()
          where id = $1`,
        [session.storeId, timezone, Math.round(tax * 100), JSON.stringify(week), hoursText(week)],
      );
      await sql(
        `update store_setup_progress
            set current_step = 4,
                completed_steps = (select array(select distinct unnest(completed_steps || ARRAY[1,2,3]))),
                saved_for_later = false,
                updated_at = now()
          where store_id = $1`,
        [session.storeId],
      );
      return json({ ok: true, nextStep: 4 });
    }

    if (action === "advance") {
      const step = Number(body.step);
      if (!Number.isInteger(step) || step < 4 || step > 7) {
        return json({ error: "Choose a setup step." }, 400);
      }
      const next = Math.min(step + 1, 7);
      const finished = step === 7;
      await sql(
        `update store_setup_progress
            set current_step = $2,
                completed_steps = (select array(select distinct unnest(completed_steps || ARRAY[$3]))),
                saved_for_later = false,
                finished_at = case when $4 then now() else finished_at end,
                updated_at = now()
          where store_id = $1`,
        [session.storeId, finished ? 7 : next, step, finished],
      );
      return json({ ok: true, nextStep: finished ? 7 : next, finished });
    }

    return json({ error: "Choose what to save." }, 400);
  });
}
