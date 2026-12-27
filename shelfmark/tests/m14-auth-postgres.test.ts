// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash } from "node:crypto";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import {
  canIssueAccountLink,
  createStaffHandoffLink,
  ensureOwnerStaffAccount,
  hashPassword,
  inviteStaff,
  OWNER_LOGIN_EMAIL,
  type AccountLinkCheck,
} from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { seedStoreBranding } from "../src/lib/branding";
import { singleStorePilotOn } from "../src/lib/pilot";

const pilotAtLoad = process.env.CYPRESSBOUND_SINGLE_STORE_PILOT;

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const STORE = "the-printed-page-ingram";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function tokenFromPath(path: string | undefined): string {
  return path?.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
}

async function restoreDevOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return flagship;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
  return flagship;
}

async function makeStore(slug: string, ownerSub: string) {
  const store = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ($1, $2, $2, '2 Main Street')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
    [slug, slug],
  );
  await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [store!.id]);
  await seedStoreBranding(store!.id, slug, "2 Main Street");
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ($1, $2, 'OWNER', $3, 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [ownerSub, store!.id, slug],
  );
  return store!;
}

function baseCheck(overrides: Partial<AccountLinkCheck> = {}): AccountLinkCheck {
  return {
    callerSub: "owner-a",
    callerRole: "OWNER",
    targetSub: "clerk-a",
    storeId: "store-a",
    memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }],
    createdByThisInvite: false,
    neverSignedIn: false,
    issueKind: "handoff",
    ...overrides,
  };
}

describe.skipIf(!databaseUrl)("postgres staff link races", () => {
  afterEach(async () => {
    if (pilotAtLoad === undefined) delete (process.env as Record<string, string | undefined>).CYPRESSBOUND_SINGLE_STORE_PILOT;
    else process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = pilotAtLoad;
    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    await resetPersistedRateLimits();
  });

  it("lets exactly one of 25 parallel redeems use the same token", async () => {
    const flagship = await restoreDevOwner();
    const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword("printed-page-owner")]);
    const invited = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: "pg-redeem-race@example.com",
      displayName: "Redeem Race",
      role: "CLERK",
    });
    const token = !(invited instanceof Response) ? tokenFromPath(invited.path) : "";
    expect(token).not.toBe("");
    const passwordHash = await hashPassword("redeem-race-password");
    const clients = await Promise.all(Array.from({ length: 25 }, async () => {
      const client = new pg.Client({ connectionString: databaseUrl });
      await client.connect();
      return client;
    }));
    try {
      const results = await Promise.all(clients.map((client) => client.query<{ result: string }>(
        `select app_private.staff_consume_password_token($1, $2) as result`,
        [hashToken(token), passwordHash],
      )));
      const outcomes = results.map((row) => row.rows[0]?.result);
      expect(outcomes.filter((result) => result === "ok")).toHaveLength(1);
      expect(outcomes.filter((result) => result !== "ok")).toHaveLength(24);
    } finally {
      await Promise.all(clients.map((client) => client.end()));
    }
    const account = await sqlOne<{ password_hash: string | null }>(
      `select password_hash from staff_accounts where email = 'pg-redeem-race@example.com'`,
    );
    expect(account?.password_hash).toBe(passwordHash);
  }, 60000);

  it("keeps a store B handoff issued before the other store invite is only pending", async () => {
    const flagship = await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pg-race-store-b", "user:dev");
    for (let round = 0; round < 25; round += 1) {
      const email = `pg-handoff-race-${round}@example.com`;
      const userSub = `staff:pg-handoff-race-${round}`;
      await sql(
        `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
         values ($1, $2, 'Race Clerk', 'ACTIVE', $3, now())`,
        [email, userSub, await hashPassword("race-clerk-password")],
      );
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
         values ($1, $2, 'CLERK', 'Race Clerk', 'ACTIVE')`,
        [userSub, storeB.id],
      );
      const [inviteResult, handoffResult] = await Promise.all([
        inviteStaff({
          request: new Request("http://127.0.0.1:43123/api/staff"),
          storeId: flagship!.id,
          invitedBy: "user:dev",
          callerRole: "OWNER",
          emailRaw: email,
          displayName: "Race Clerk",
          role: "CLERK",
        }),
        createStaffHandoffLink({
          storeId: storeB.id,
          userSub,
          callerSub: "user:dev",
          callerRole: "OWNER",
        }),
      ]);
      if (singleStorePilotOn()) {
        expect(inviteResult instanceof Response).toBe(true);
        const flagshipSeat = await sqlOne<{ n: string }>(
          `select count(*)::text as n from store_memberships where user_sub = $1 and store_id = $2`,
          [userSub, flagship!.id],
        );
        expect(flagshipSeat?.n).toBe("0");
        continue;
      }
      expect(inviteResult instanceof Response).toBe(false);
      if (!(inviteResult instanceof Response)) expect(inviteResult.path).toBeUndefined();
      const seats = await sql<{ store_id: string; access_status: string }>(
        `select store_id, access_status from store_memberships where user_sub = $1`,
        [userSub],
      );
      expect(seats.find((row) => row.store_id === storeB.id)?.access_status).toBe("ACTIVE");
      expect(seats.find((row) => row.store_id === flagship!.id)?.access_status).toBe("PENDING");
      const handoffPath = !(handoffResult instanceof Response) ? handoffResult.path : "";
      if (!handoffPath) {
        expect(handoffResult instanceof Response).toBe(true);
        continue;
      }
      const redeemed = await sqlOne<{ result: string }>(
        `select app_private.staff_consume_password_token($1, $2) as result`,
        [hashToken(tokenFromPath(handoffPath)), await hashPassword("handoff-race-password")],
      );
      expect(redeemed?.result).toBe("ok");
      const after = await sql<{ store_id: string; access_status: string }>(
        `select store_id, access_status from store_memberships where user_sub = $1`,
        [userSub],
      );
      expect(after.find((row) => row.store_id === storeB.id)?.access_status).toBe("ACTIVE");
      expect(after.find((row) => row.store_id === flagship!.id)?.access_status).toBe("PENDING");
    }
  }, 120000);

  it("keeps store B's original link after store A invites the same new email", async () => {
    const flagship = await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pg-stale-store-b", "user:dev");
    const email = "pg-stale-link@example.com";
    const fromB = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: storeB.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Stale Link",
      role: "CLERK",
    });
    const tokenB = !(fromB instanceof Response) ? tokenFromPath(fromB.path) : "";
    expect(tokenB).not.toBe("");
    const fromA = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Stale Link",
      role: "CO_OWNER_MANAGER",
    });
    if (singleStorePilotOn()) {
      expect(fromA instanceof Response).toBe(true);
      const kept = await sqlOne<{ result: string }>(
        `select app_private.staff_consume_password_token($1, $2) as result`,
        [hashToken(tokenB), await hashPassword("stale-link-password")],
      );
      expect(kept?.result).toBe("ok");
      return;
    }
    expect(fromA instanceof Response).toBe(false);
    if (!(fromA instanceof Response)) expect(fromA.path).toBeUndefined();
    const account = await sqlOne<{ id: string; user_sub: string; password_hash: string | null }>(
      `select id, user_sub, password_hash from staff_accounts where email = $1`,
      [email],
    );
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null and store_id is not null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
    const redeemed = await sqlOne<{ result: string }>(
      `select app_private.staff_consume_password_token($1, $2) as result`,
      [hashToken(tokenB), await hashPassword("stale-link-password")],
    );
    expect(redeemed?.result).toBe("ok");
    const after = await sqlOne<{ password_hash: string | null }>(
      `select password_hash from staff_accounts where email = $1`,
      [email],
    );
    expect(after?.password_hash).toBeTruthy();
    const seats = await sql<{ store_id: string; access_status: string }>(
      `select store_id, access_status from store_memberships where user_sub = $1`,
      [account!.user_sub],
    );
    expect(seats.find((row) => row.store_id === storeB.id)?.access_status).toBe("ACTIVE");
    expect(seats.find((row) => row.store_id === flagship!.id)?.access_status).toBe("PENDING");
  });

  it("keeps the cross-store link truth table", async () => {
    await restoreDevOwner();
    const rows: Array<{ input: AccountLinkCheck; allowed: boolean }> = [
      { input: baseCheck(), allowed: true },
      { input: baseCheck({ callerRole: "CO_OWNER_MANAGER", callerSub: "manager-a" }), allowed: true },
      { input: baseCheck({ callerRole: "CLERK", callerSub: "other-clerk" }), allowed: false },
      { input: baseCheck({ memberships: [{ storeId: "store-b", role: "CLERK", accessStatus: "ACTIVE" }] }), allowed: false },
      { input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }, { storeId: "store-b", role: "CLERK", accessStatus: "ACTIVE" }] }), allowed: false },
      { input: baseCheck({ memberships: [{ storeId: "store-c", role: "OWNER", accessStatus: "ACTIVE" }, { storeId: "store-a", role: "CLERK", accessStatus: "PENDING" }], neverSignedIn: true }), allowed: false },
    ];
    for (const row of rows) expect(canIssueAccountLink(row.input)).toBe(row.allowed);

    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
    const storeB = await makeStore("pg-truth-store-b", "user:dev");
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values
         ('pg-owner-a@example.com', 'staff:pg-owner-a', 'Owner A', 'ACTIVE', $1, now()),
         ('pg-manager-b@example.com', 'staff:pg-manager-b', 'Manager B', 'ACTIVE', $2, now()),
         ('pg-viewer-owner@example.com', 'staff:pg-viewer-owner', 'Viewer Owner', 'ACTIVE', null, null),
         ('pg-multi-clerk@example.com', 'staff:pg-multi-clerk', 'Multi Clerk', 'ACTIVE', $3, now()),
         ('pg-sole-clerk@example.com', 'staff:pg-sole-clerk', 'Sole Clerk', 'ACTIVE', $4, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE'`,
      [
        await hashPassword("owner-a-password"),
        await hashPassword("manager-b-password"),
        await hashPassword("multi-clerk-password"),
        await hashPassword("sole-clerk-password"),
      ],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status) values
         ('staff:pg-owner-a', $1, 'OWNER', 'Owner A', 'ACTIVE'),
         ('staff:pg-manager-b', $2, 'CO_OWNER_MANAGER', 'Manager B', 'ACTIVE'),
         ('staff:pg-viewer-owner', $1, 'OWNER', 'Viewer Owner', 'ACTIVE'),
         ('staff:pg-multi-clerk', $1, 'CLERK', 'Multi Clerk', 'ACTIVE'),
         ('staff:pg-multi-clerk', $2, 'CLERK', 'Multi Clerk', 'ACTIVE'),
         ('staff:pg-sole-clerk', $2, 'CLERK', 'Sole Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = excluded.role, access_status = 'ACTIVE'`,
      [flagship!.id, storeB.id],
    );

    const ownerHandoff = await createStaffHandoffLink({
      storeId: storeB.id,
      userSub: "staff:pg-owner-a",
      callerSub: "staff:pg-manager-b",
      callerRole: "CO_OWNER_MANAGER",
    });
    expect(ownerHandoff instanceof Response).toBe(true);

    const multiHandoff = await createStaffHandoffLink({
      storeId: storeB.id,
      userSub: "staff:pg-multi-clerk",
      callerSub: "staff:pg-manager-b",
      callerRole: "CO_OWNER_MANAGER",
    });
    expect(multiHandoff instanceof Response).toBe(true);

    const viewerInvite = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: storeB.id,
      invitedBy: "staff:pg-manager-b",
      callerRole: "CO_OWNER_MANAGER",
      emailRaw: "pg-viewer-owner@example.com",
      displayName: "Viewer Owner",
      role: "CLERK",
    });
    if (singleStorePilotOn()) {
      expect(viewerInvite instanceof Response).toBe(true);
    } else {
      expect(viewerInvite instanceof Response).toBe(false);
      if (!(viewerInvite instanceof Response)) expect(viewerInvite.path).toBeUndefined();
    }

    const clerkHandoff = await createStaffHandoffLink({
      storeId: storeB.id,
      userSub: "staff:pg-sole-clerk",
      callerSub: "staff:pg-manager-b",
      callerRole: "CO_OWNER_MANAGER",
    });
    expect(clerkHandoff instanceof Response).toBe(false);
    if (!(clerkHandoff instanceof Response)) expect(clerkHandoff.path).toContain("/reset-password?token=");

    const wrongStore = await createStaffHandoffLink({
      storeId: flagship!.id,
      userSub: "staff:pg-sole-clerk",
      callerSub: "user:dev",
      callerRole: "OWNER",
    });
    expect(wrongStore instanceof Response).toBe(true);
  });

  it("never lets an old link redeem when a membership insert overlaps the redeem", async () => {
    const flagship = await restoreDevOwner();
    const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword("printed-page-owner")]);
    const storeB = await makeStore("pg-overlap-store-b", "user:dev");
    for (let round = 0; round < 25; round += 1) {
      const email = `pg-overlap-${round}@example.com`;
      const invited = await inviteStaff({
        request: new Request("http://127.0.0.1:43123/api/staff"),
        storeId: flagship!.id,
        invitedBy: "user:dev",
        callerRole: "OWNER",
        emailRaw: email,
        displayName: "Overlap Clerk",
        role: "CLERK",
      });
      const token = !(invited instanceof Response) ? tokenFromPath(invited.path) : "";
      expect(token).not.toBe("");
      const account = await sqlOne<{ id: string; user_sub: string }>(
        `select id, user_sub from staff_accounts where email = $1`,
        [email],
      );
      const passwordHash = await hashPassword(`overlap-password-${round}`);
      const redeemClient = new pg.Client({ connectionString: databaseUrl });
      const insertClient = new pg.Client({ connectionString: databaseUrl });
      await redeemClient.connect();
      await insertClient.connect();
      try {
        const [redeemed] = await Promise.all([
          redeemClient.query<{ result: string }>(
            `select app_private.staff_consume_password_token($1, $2) as result`,
            [hashToken(token), passwordHash],
          ),
          insertClient.query(
            `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
             values ($1, $2, 'CLERK', 'Overlap Clerk', 'PENDING')`,
            [account!.user_sub, storeB.id],
          ),
        ]);
        const again = await sqlOne<{ result: string }>(
          `select app_private.staff_consume_password_token($1, $2) as result`,
          [hashToken(token), await hashPassword("overlap-second-try")],
        );
        expect(again?.result).not.toBe("ok");
        const saved = await sqlOne<{ password_hash: string | null }>(
          `select password_hash from staff_accounts where id = $1`,
          [account!.id],
        );
        if (redeemed.rows[0]?.result === "ok") {
          expect(saved?.password_hash).toBe(passwordHash);
        } else {
          expect(saved?.password_hash).toBeNull();
        }
      } finally {
        await redeemClient.end();
        await insertClient.end();
      }
    }
  }, 120000);
});
