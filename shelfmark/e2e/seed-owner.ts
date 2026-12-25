// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { createInitialOwnerPasswordLink, ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { seedStoreBranding } from "../src/lib/branding";

const STORE = "the-printed-page-ingram";
const STORE_B = "other-books-e2e";
const STORE_B_OWNER_EMAIL = "owner-b-e2e@example.com";
const STORE_B_OWNER_PASSWORD = "store-b-owner-1";
const CLERK_A_EMAIL = "clerk-a-e2e@example.com";
const CLERK_A_PASSWORD = "clerk-a-password-1";
const MANAGER_EMAIL = "manager-e2e@example.com";
const MANAGER_PASSWORD = "manager-password-1";

async function upsertStaff(email: string, userSub: string, displayName: string, password: string) {
  await sql(
    `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
     values ($1, $2, $3, 'ACTIVE', $4, now())
     on conflict (email) do update set
       user_sub = excluded.user_sub,
       display_name = excluded.display_name,
       status = 'ACTIVE',
       password_hash = excluded.password_hash,
       password_set_at = now()`,
    [email, userSub, displayName, await hashPassword(password)],
  );
}

async function main() {
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
  if (!flagship) throw new Error("Flagship store is missing.");
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ('user:dev', $1, 'OWNER', 'Store owner', 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [flagship.id],
  );
  await ensureOwnerStaffAccount();
  await sql(`update staff_accounts set password_hash = null, password_set_at = null where email = $1`, [OWNER_LOGIN_EMAIL]);
  await resetPersistedRateLimits();
  const owner = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  if (!owner) throw new Error("Owner staff account is missing.");
  const link = await createInitialOwnerPasswordLink(flagship.id, owner.user_sub);

  await upsertStaff(CLERK_A_EMAIL, "staff:clerk-a-e2e", "Store A Clerk", CLERK_A_PASSWORD);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ('staff:clerk-a-e2e', $1, 'CLERK', 'Store A Clerk', 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'CLERK', access_status = 'ACTIVE'`,
    [flagship.id],
  );
  await upsertStaff(MANAGER_EMAIL, "staff:manager-e2e", "Store Manager", MANAGER_PASSWORD);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ('staff:manager-e2e', $1, 'CO_OWNER_MANAGER', 'Store Manager', 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'CO_OWNER_MANAGER', access_status = 'ACTIVE'`,
    [flagship.id],
  );

  const storeB = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ($1, 'Other Books', 'Other Books', '1 Main Street')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
    [STORE_B],
  );
  if (!storeB) throw new Error("Store B is missing.");
  await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [storeB.id]);
  await seedStoreBranding(storeB.id, "Other Books", "1 Main Street");
  await upsertStaff(STORE_B_OWNER_EMAIL, "staff:owner-b-e2e", "Store B Owner", STORE_B_OWNER_PASSWORD);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ('staff:owner-b-e2e', $1, 'OWNER', 'Store B Owner', 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [storeB.id],
  );

  const out = path.resolve("e2e/.seed.json");
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify({
    ownerEmail: OWNER_LOGIN_EMAIL,
    ownerSetPasswordPath: link.path,
    ownerUserSub: owner.user_sub,
    store: STORE,
    storeB: STORE_B,
    storeBOwnerEmail: STORE_B_OWNER_EMAIL,
    storeBOwnerPassword: STORE_B_OWNER_PASSWORD,
    clerkAEmail: CLERK_A_EMAIL,
    clerkAPassword: CLERK_A_PASSWORD,
    managerEmail: MANAGER_EMAIL,
    managerPassword: MANAGER_PASSWORD,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
