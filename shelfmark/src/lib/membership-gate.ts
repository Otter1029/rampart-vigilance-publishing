// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction } from "./db";
import { PILOT_OTHER_STORE, singleStorePilotOn } from "./pilot";

export type MembershipInsertResult = "ok" | "exists" | "pilot_blocked" | "invalid" | "bad_role" | "bad_status";

export async function lockMembershipEmail(userSub: string): Promise<void> {
  const account = await sqlOne<{ email: string }>(
    `select email from staff_accounts where user_sub = $1`,
    [userSub],
  );
  await sql(`select app_private.staff_lock_email($1)`, [account?.email || userSub]);
}

export async function insertGatedMembership(input: {
  userSub: string;
  storeId: string;
  role: string;
  displayName: string | null;
  accessStatus?: "ACTIVE" | "PENDING" | "DISABLED";
}): Promise<MembershipInsertResult> {
  return withTransaction(async () => {
    await lockMembershipEmail(input.userSub);
    if (singleStorePilotOn()) {
      const other = await sqlOne<{ n: string }>(
        `select count(*)::text as n from store_memberships where user_sub = $1 and store_id <> $2`,
        [input.userSub, input.storeId],
      );
      if (Number(other?.n ?? 0) > 0) return "pilot_blocked";
    }
    const row = await sqlOne<{ result: MembershipInsertResult }>(
      `select app_private.staff_insert_store_membership($1, $2::uuid, $3, $4, $5, $6) as result`,
      [
        input.userSub,
        input.storeId,
        input.role,
        input.displayName,
        input.accessStatus ?? "ACTIVE",
        singleStorePilotOn(),
      ],
    );
    return row?.result ?? "invalid";
  });
}

export function pilotBlockedResponse(): Response {
  return Response.json({ error: PILOT_OTHER_STORE }, { status: 409 });
}
