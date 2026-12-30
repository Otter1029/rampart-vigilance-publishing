// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import StoreAboutPage from "../src/app/s/[storeSlug]/about/page";
import StorefrontPage from "../src/app/s/[storeSlug]/page";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";
import { ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";
import { publicHttpsUrl } from "../src/lib/store-profile";

const STORE = "the-printed-page-ingram";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.find((value) => value.startsWith("cypressbound_staff="))?.split(";")[0] ?? "";
}

async function restoreDevOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
}

afterEach(() => {
  delete process.env.CURSOR_APP_ID;
  clearTenantContext();
});

describe("store profile and public about page", () => {
  it("rejects javascript links and non-image logos", async () => {
    await restoreDevOwner();
    expect(() => publicHttpsUrl("javascript:alert(1)")).toThrow(/https/);
    expect(() => publicHttpsUrl("data:text/html,hi")).toThrow(/https/);
    expect(publicHttpsUrl("https://example.com/store")).toBe("https://example.com/store");

    const { PUT } = await import("../src/app/api/v1/staff/store-profile/route");
    const rejected = await PUT(new Request(`http://127.0.0.1:43123/api/v1/staff/store-profile?store=${STORE}`, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({
        street: "610 Highway 39",
        unit: "Unit B",
        city: "Ingram",
        region: "TX",
        postal: "78025",
        website: "javascript:alert(1)",
      }),
    }));
    expect(rejected.status).toBe(400);
    expect(await rejected.text()).toMatch(/https/);

    const { POST: upload } = await import("../src/app/api/v1/staff/branding/logo/route");
    const svg = new FormData();
    svg.set("logo", new File(["<svg xmlns='http://www.w3.org/2000/svg'></svg>"], "logo.svg", { type: "image/svg+xml" }));
    const svgResponse = await upload(new Request(`http://127.0.0.1:43123/api/v1/staff/branding/logo?store=${STORE}`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123", "x-cypressbound-csrf": "cypressbound" },
      body: svg,
    }));
    expect(svgResponse.status).toBe(400);

    const html = new FormData();
    html.set("logo", new File(["<html><script>alert(1)</script></html>"], "logo.html", { type: "text/html" }));
    const htmlResponse = await upload(new Request(`http://127.0.0.1:43123/api/v1/staff/branding/logo?store=${STORE}`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123", "x-cypressbound-csrf": "cypressbound" },
      body: html,
    }));
    expect(htmlResponse.status).toBe(400);

    const huge = new FormData();
    huge.set("logo", new File([new Uint8Array(2 * 1024 * 1024 + 1)], "logo.png", { type: "image/png" }));
    const hugeResponse = await upload(new Request(`http://127.0.0.1:43123/api/v1/staff/branding/logo?store=${STORE}`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123", "x-cypressbound-csrf": "cypressbound" },
      body: huge,
    }));
    expect(hugeResponse.status).toBe(400);
    expect(await hugeResponse.text()).toMatch(/2 MB/);
  });

  it("renders the public about page with store details and no staff records", async () => {
    await restoreDevOwner();
    await sql(
      `update store_branding set tagline = $2, about_text = $3, website_url = $4 where store_id = (select id from stores where slug = $1)`,
      [STORE, "Independent bookstore in Ingram, TX", "A quiet room of shelves for neighbors.", "https://example.com"],
    );
    const about = renderToStaticMarkup(await StoreAboutPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    const storefront = renderToStaticMarkup(await StorefrontPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    expect(storefront).toContain(`/s/${STORE}/about`);
    expect(about).toContain("The Printed Page");
    expect(about).toContain("A quiet room of shelves for neighbors.");
    expect(about).toContain("610 Highway 39");
    expect(about).toContain("https://example.com");
    await sql(
      `update stores
          set hours_json = $2::jsonb,
              hours_text = $3
        where slug = $1`,
      [
        STORE,
        JSON.stringify({
          mon: { open: false, start: "10:00", end: "17:00" },
          tue: { open: true, start: "10:00", end: "17:00" },
          wed: { open: true, start: "10:00", end: "17:00" },
          thu: { open: true, start: "10:00", end: "17:00" },
          fri: { open: true, start: "10:00", end: "17:00" },
          sat: { open: true, start: "10:00", end: "17:00" },
          sun: { open: false, start: "10:00", end: "17:00" },
        }),
        "Monday closed. Tuesday 10:00–17:00. Wednesday 10:00–17:00. Thursday 10:00–17:00. Friday 10:00–17:00. Saturday 10:00–17:00. Sunday closed",
      ],
    );
    const hoursStorefront = renderToStaticMarkup(await StorefrontPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    const hoursAbout = renderToStaticMarkup(await StoreAboutPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    for (const line of ["Monday closed", "Tuesday 10:00–17:00", "Wednesday 10:00–17:00", "Thursday 10:00–17:00", "Friday 10:00–17:00", "Saturday 10:00–17:00", "Sunday closed"]) {
      expect(hoursAbout).toContain(line);
      expect(hoursStorefront).toContain(line);
    }
    expect(hoursStorefront).toContain("Visit");
    for (const html of [about, storefront]) {
      expect(html).not.toContain(OWNER_LOGIN_EMAIL);
      expect(html).not.toMatch(/employee record/i);
      expect(html).not.toContain("user:dev");
      expect(html).not.toMatch(/staff_accounts|membership_id|hr_document/i);
    }

    const { GET } = await import("../src/app/api/public/[storeSlug]/profile/route");
    const profile = await GET(new Request(`http://127.0.0.1:43123/api/public/${STORE}/profile`), {
      params: Promise.resolve({ storeSlug: STORE }),
    });
    expect(profile.status).toBe(200);
    const body = await profile.text();
    expect(body).toContain("The Printed Page");
    expect(body).not.toContain(OWNER_LOGIN_EMAIL);
    expect(body).not.toMatch(/employee/i);
  });

  it("keeps profile edits inside the signed-in store", async () => {
    await restoreDevOwner();
    const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2 where id = $1`, [owner!.id, await hashPassword("printed-page-owner")]);
    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, square_location_name, address)
       values ('other-store-profile', 'Other Store', 'Other Store LLC', 'Other Store', '1 Other Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('other-owner@example.com', 'user:other-owner', 'Other Owner', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE', password_set_at = now()`,
      [await hashPassword("other-owner-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('user:other-owner', $1, 'OWNER', 'Other Owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );

    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "other-owner@example.com", password: "other-owner-password" }),
    }));
    expect(signed.status, await signed.clone().text()).toBe(200);
    const cookie = cookieFrom(signed);
    process.env.CURSOR_APP_ID = "test-app";

    const { PUT } = await import("../src/app/api/v1/staff/store-profile/route");
    const crossed = await PUT(new Request(`http://127.0.0.1:43123/api/v1/staff/store-profile?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({
        street: "9 Hidden Lane",
        city: "Nowhere",
        region: "TX",
        postal: "78000",
        about: "Should not save",
      }),
    }));
    expect([403, 404]).toContain(crossed.status);

    process.env.CURSOR_APP_ID = "test-app";
    const { DELETE: logoDelete } = await import("../src/app/api/v1/staff/branding/logo/route");
    const logoCross = await logoDelete(new Request(`http://127.0.0.1:43123/api/v1/staff/branding/logo?store=${STORE}`, {
      method: "DELETE",
      headers: headers({ cookie }),
    }));
    expect([403, 404]).toContain(logoCross.status);
  });
});
