// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StoreAboutPage from "../src/app/s/[storeSlug]/about/page";
import StorefrontPage from "../src/app/s/[storeSlug]/page";
import { sqlOne } from "../src/lib/db";
import { OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";

const restricted = process.env.CYPRESSBOUND_RESTRICTED_PROFILE === "1";
const openSlug = process.env.PUBLIC_PROFILE_OPEN_SLUG || "the-printed-page-ingram";
const closedSlug = process.env.PUBLIC_PROFILE_CLOSED_SLUG || "";

function isNotFound(error: unknown): boolean {
  const digest = error && typeof error === "object" && "digest" in error ? String((error as { digest?: string }).digest ?? "") : "";
  const message = error instanceof Error ? error.message : String(error);
  return digest.includes("404") || /NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/i.test(`${digest} ${message}`);
}

async function pageStatus(render: () => Promise<unknown>): Promise<{ status: number; html: string }> {
  try {
    const html = renderToStaticMarkup(await render() as never);
    return { status: 200, html };
  } catch (error) {
    if (isNotFound(error)) return { status: 404, html: "" };
    throw error;
  }
}

describe.skipIf(!restricted)("restricted cypressbound_app public store pages", () => {
  it("serves open public pages and hides closed stores with no tenant context", async () => {
    clearTenantContext();
    const role = await sqlOne<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>(
      `select current_user, r.rolsuper, r.rolbypassrls
         from pg_roles r
        where r.rolname = current_user`,
    );
    expect(role).toEqual({ current_user: "cypressbound_app", rolsuper: false, rolbypassrls: false });
    const hidden = await sqlOne<{ n: string }>(`select count(*)::text as n from stores`);
    expect(hidden?.n).toBe("0");

    const storefront = await pageStatus(() => StorefrontPage({ params: Promise.resolve({ storeSlug: openSlug }) }));
    const about = await pageStatus(() => StoreAboutPage({ params: Promise.resolve({ storeSlug: openSlug }) }));
    const { GET } = await import("../src/app/api/public/[storeSlug]/profile/route");
    const profile = await GET(new Request(`http://127.0.0.1:43123/api/public/${openSlug}/profile`), {
      params: Promise.resolve({ storeSlug: openSlug }),
    });
    expect(storefront.status).toBe(200);
    expect(about.status).toBe(200);
    expect(profile.status).toBe(200);
    const body = await profile.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["about", "address", "displayName", "email", "hours", "logoUrl", "phone", "slug", "social", "tagline"]);
    expect(body.displayName).toBeTruthy();
    for (const html of [storefront.html, about.html]) {
      expect(html).toContain(String(body.displayName));
      expect(html).not.toContain(OWNER_LOGIN_EMAIL);
      expect(html).not.toMatch(/staff_accounts|membership_id|password_hash|employee record/i);
    }
    expect(JSON.stringify(body)).not.toContain(OWNER_LOGIN_EMAIL);
    expect(JSON.stringify(body)).not.toMatch(/staff_accounts|membership_id|password_hash/i);

    const hiddenChannels = await sqlOne<{ n: string }>(`select count(*)::text as n from store_channels`);
    expect(hiddenChannels?.n).toBe("0");
    await expect(sqlOne(`select count(*)::text as n from store_interest_leads`)).rejects.toThrow(/permission denied|row-level security/i);
    const submitted = await sqlOne<{ ref_id: string }>(
      `select ref_id from app_private.submit_store_interest_lead($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      ["Restricted Books", "Owner", "owner@example.com", "", "Ingram, TX", "", "", "Under 2,500", "$49/mo", "", "test", "https://example.com/get-started"],
    );
    expect(submitted?.ref_id).toMatch(/^CB-SIGNUP-/);
    await expect(sqlOne(`select count(*)::text as n from store_interest_leads`)).rejects.toThrow(/permission denied|row-level security/i);
    const { GET: channelsGet } = await import("../src/app/api/public/[storeSlug]/channels/route");
    const channels = await channelsGet(new Request(`http://127.0.0.1:43123/api/public/${openSlug}/channels`), {
      params: Promise.resolve({ storeSlug: openSlug }),
    });
    expect(channels.status).toBe(200);
    const channelBody = await channels.json() as { channels: Array<{ kind: string; label: string; url: string }> };
    expect(channelBody.channels.map((row) => row.label).sort()).toEqual(["Facebook", "Website"]);
    expect(channelBody.channels.map((row) => row.url).sort()).toEqual([
      "https://www.facebook.com/profile.php?id=61575443351931",
      "https://www.theprintedpage-ingram.com/",
    ]);
    expect(JSON.stringify(channelBody)).not.toMatch(/staff_accounts|password_hash|public_email|address/i);

    expect(closedSlug).toBeTruthy();
    const closedStorefront = await pageStatus(() => StorefrontPage({ params: Promise.resolve({ storeSlug: closedSlug }) }));
    const closedAbout = await pageStatus(() => StoreAboutPage({ params: Promise.resolve({ storeSlug: closedSlug }) }));
    const closedProfile = await GET(new Request(`http://127.0.0.1:43123/api/public/${closedSlug}/profile`), {
      params: Promise.resolve({ storeSlug: closedSlug }),
    });
    expect(closedStorefront.status).toBe(404);
    expect(closedAbout.status).toBe(404);
    expect(closedProfile.status).toBe(404);
    const closedChannels = await channelsGet(new Request(`http://127.0.0.1:43123/api/public/${closedSlug}/channels`), {
      params: Promise.resolve({ storeSlug: closedSlug }),
    });
    expect(closedChannels.status).toBe(200);
    expect(await closedChannels.json()).toEqual({ channels: [] });
  });
});
