// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StoreAboutPage from "../src/app/s/[storeSlug]/about/page";
import StorefrontPage from "../src/app/s/[storeSlug]/page";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";
import { ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";
import { mutationGuard } from "../src/lib/request-guard";

const STORE = "the-printed-page-ingram";
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

function headers(extra: Record<string, string> = {}) {
  return {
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
  if (!flagship) throw new Error("flagship missing");
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
  return flagship;
}

async function signIn(email: string, password: string): Promise<string> {
  const { POST } = await import("../src/app/api/auth/sign-in/route");
  const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  }));
  expect(signed.status, await signed.clone().text()).toBe(200);
  return cookieFrom(signed);
}

afterEach(() => {
  delete process.env.CURSOR_APP_ID;
  clearTenantContext();
});

describe("employee photos and records", () => {
  it("lets the app upload employee photos and record files", async () => {
    const photo = await mutationGuard(new Request("http://127.0.0.1:43123/api/v1/staff/employee-photos?store=the-printed-page-ingram", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:43123",
        host: "127.0.0.1:43123",
        "content-type": "multipart/form-data; boundary=abc",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "--abc--",
    }));
    const record = await mutationGuard(new Request("http://127.0.0.1:43123/api/v1/staff/employee-records?store=the-printed-page-ingram", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:43123",
        host: "127.0.0.1:43123",
        "content-type": "multipart/form-data; boundary=abc",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "--abc--",
    }));
    expect(photo).toBeNull();
    expect(record).toBeNull();
  });

  it("forces row security on employee records", async () => {
    await restoreDevOwner();
    const forced = await sqlOne<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'employee_records'`,
    );
    expect(forced).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    const membership = await sqlOne<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'store_memberships'`,
    );
    expect(membership).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it("rejects a script photo and keeps records off public pages", async () => {
    const flagship = await restoreDevOwner();
    const member = await sqlOne<{ id: string }>(
      `select id from store_memberships where store_id = $1 and user_sub = 'user:dev'`,
      [flagship.id],
    );
    const { POST: photo } = await import("../src/app/api/v1/staff/employee-photos/route");
    const bad = new FormData();
    bad.set("membership_id", member!.id);
    bad.set("photo", new File(["<svg></svg>"], "face.svg", { type: "image/svg+xml" }));
    const rejected = await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: bad,
    }));
    expect(rejected.status).toBe(400);

    const huge = new FormData();
    huge.set("membership_id", member!.id);
    huge.set("photo", new File([new Uint8Array(2 * 1024 * 1024 + 8)], "face.png", { type: "image/png" }));
    const tooBig = await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: huge,
    }));
    expect(tooBig.status).toBe(400);

    const good = new FormData();
    good.set("membership_id", member!.id);
    good.set("job_title", "Floor lead");
    good.set("photo", new File([PNG], "face.png", { type: "image/png" }));
    const savedPhoto = await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: good,
    }));
    expect(savedPhoto.status, await savedPhoto.clone().text()).toBe(200);

    const { POST: create } = await import("../src/app/api/v1/staff/employee-records/route");
    const record = new FormData();
    record.set("membership_id", member!.id);
    record.set("record_type", "note");
    record.set("title", "Private onboarding note");
    record.set("notes", "Do not publish this.");
    record.set("document", new File(["hello store"], "note.txt", { type: "text/plain" }));
    const created = await create(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: record,
    }));
    expect(created.status, await created.clone().text()).toBe(200);
    const createdBody = await created.json() as { id: string };

    const script = new FormData();
    script.set("membership_id", member!.id);
    script.set("record_type", "hr_document");
    script.set("title", "Bad file");
    script.set("document", new File(["<html>nope</html>"], "note.html", { type: "text/html" }));
    const badDoc = await create(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: script,
    }));
    expect(badDoc.status).toBe(400);

    const { GET: download } = await import("../src/app/api/v1/staff/employee-records/[id]/download/route");
    const file = await download(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${createdBody.id}/download?store=${STORE}`, {
      headers: headers(),
    }), { params: Promise.resolve({ id: createdBody.id }) });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");

    const { GET: photoFile } = await import("../src/app/api/v1/staff/employee-photos/[membershipId]/route");
    const photoResponse = await photoFile(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos/${member!.id}?store=${STORE}`, {
      headers: headers(),
    }), { params: Promise.resolve({ membershipId: member!.id }) });
    expect(photoResponse.status).toBe(200);
    expect(photoResponse.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(photoResponse.headers.get("x-content-type-options")).toBe("nosniff");

    const badPhoto = await photoFile(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos/not-a-uuid?store=${STORE}`, {
      headers: headers(),
    }), { params: Promise.resolve({ membershipId: "not-a-uuid" }) });
    expect(badPhoto.status).toBe(404);
    const { GET: oneRecord } = await import("../src/app/api/v1/staff/employee-records/[id]/route");
    const badRecord = await oneRecord(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/not-a-uuid?store=${STORE}`, {
      headers: headers(),
    }), { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(badRecord.status).toBe(404);
    const badDownload = await download(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/not-a-uuid/download?store=${STORE}`, {
      headers: headers(),
    }), { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(badDownload.status).toBe(404);

    const about = renderToStaticMarkup(await StoreAboutPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    const storefront = renderToStaticMarkup(await StorefrontPage({ params: Promise.resolve({ storeSlug: STORE }) }));
    for (const html of [about, storefront]) {
      expect(html).not.toContain("Private onboarding note");
      expect(html).not.toContain("Do not publish this.");
      expect(html).not.toContain("Floor lead");
      expect(html).not.toContain(OWNER_LOGIN_EMAIL);
    }
  });

  it("returns 401 when signed out and 403 for a clerk", async () => {
    const flagship = await restoreDevOwner();
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('records-clerk@example.com', 'staff:records-clerk', 'Records Clerk', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE', password_set_at = now()`,
      [await hashPassword("records-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:records-clerk', $1, 'CLERK', 'Records Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'CLERK', access_status = 'ACTIVE'`,
      [flagship.id],
    );
    const member = await sqlOne<{ id: string }>(
      `select id from store_memberships where store_id = $1 and user_sub = 'staff:records-clerk'`,
      [flagship.id],
    );

    process.env.CURSOR_APP_ID = "test-app";
    const { GET: list } = await import("../src/app/api/v1/staff/employee-records/route");
    const { POST: create } = await import("../src/app/api/v1/staff/employee-records/route");
    const { GET: one, PATCH, DELETE } = await import("../src/app/api/v1/staff/employee-records/[id]/route");
    const { GET: download } = await import("../src/app/api/v1/staff/employee-records/[id]/download/route");
    const { POST: photo, DELETE: removePhoto } = await import("../src/app/api/v1/staff/employee-photos/route");
    const fakeId = "00000000-0000-4000-8000-000000000099";
    const unsigned = [
      await list(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, { headers: headers() })),
      await create(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, { method: "POST", headers: headers(), body: new FormData() })),
      await one(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { headers: headers() }), { params: Promise.resolve({ id: fakeId }) }),
      await PATCH(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { method: "PATCH", headers: { ...headers(), "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: fakeId }) }),
      await DELETE(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { method: "DELETE", headers: headers() }), { params: Promise.resolve({ id: fakeId }) }),
      await download(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}/download?store=${STORE}`, { headers: headers() }), { params: Promise.resolve({ id: fakeId }) }),
      await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}`, { method: "POST", headers: headers(), body: new FormData() })),
      await removePhoto(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}&membership_id=${member!.id}`, { method: "DELETE", headers: headers() })),
    ];
    for (const response of unsigned) expect(response.status).toBe(401);

    delete process.env.CURSOR_APP_ID;
    const cookie = await signIn("records-clerk@example.com", "records-clerk-password");
    process.env.CURSOR_APP_ID = "test-app";
    const clerkCalls = [
      await list(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, { headers: headers({ cookie }) })),
      await create(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, { method: "POST", headers: headers({ cookie }), body: new FormData() })),
      await one(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { headers: headers({ cookie }) }), { params: Promise.resolve({ id: fakeId }) }),
      await PATCH(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { method: "PATCH", headers: { ...headers({ cookie }), "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: fakeId }) }),
      await DELETE(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}?store=${STORE}`, { method: "DELETE", headers: headers({ cookie }) }), { params: Promise.resolve({ id: fakeId }) }),
      await download(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records/${fakeId}/download?store=${STORE}`, { headers: headers({ cookie }) }), { params: Promise.resolve({ id: fakeId }) }),
    ];
    for (const response of clerkCalls) expect(response.status, await response.clone().text()).toBe(403);
  });

  it("blocks another store from reading or changing records and photos", async () => {
    const flagship = await restoreDevOwner();
    const member = await sqlOne<{ id: string }>(
      `select id from store_memberships where store_id = $1 and user_sub = 'user:dev'`,
      [flagship.id],
    );
    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('other-store-records', 'Other Records Store', 'Other Records LLC', '2 Other Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('records-other@example.com', 'staff:records-other', 'Other Owner', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE', password_set_at = now()`,
      [await hashPassword("records-other-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:records-other', $1, 'OWNER', 'Other Owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );
    const cookie = await signIn("records-other@example.com", "records-other-password");
    process.env.CURSOR_APP_ID = "test-app";

    const { GET: list } = await import("../src/app/api/v1/staff/employee-records/route");
    const crossedList = await list(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-records?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    expect([403, 404]).toContain(crossedList.status);

    const { POST: photo } = await import("../src/app/api/v1/staff/employee-photos/route");
    const body = new FormData();
    body.set("membership_id", member!.id);
    body.set("photo", new File([PNG], "face.png", { type: "image/png" }));
    const crossedPhoto = await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body,
    }));
    expect([403, 404]).toContain(crossedPhoto.status);

    const ownStorePhoto = await photo(new Request(`http://127.0.0.1:43123/api/v1/staff/employee-photos?store=other-store-records`, {
      method: "POST",
      headers: headers({ cookie }),
      body,
    }));
    expect([403, 404]).toContain(ownStorePhoto.status);
  });
});
