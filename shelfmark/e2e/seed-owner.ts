// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { createStaffHandoffLink, ensureOwnerStaffAccount, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";

const STORE = "the-printed-page-ingram";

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
  const link = await createStaffHandoffLink({ storeId: flagship.id, userSub: owner.user_sub });
  if (link instanceof Response) throw new Error(await link.text());
  const out = path.resolve("e2e/.seed.json");
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify({
    ownerEmail: OWNER_LOGIN_EMAIL,
    ownerSetPasswordPath: link.path,
    store: STORE,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
