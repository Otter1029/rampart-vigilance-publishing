// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction } from "@/lib/db";
import { json } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";
import { revokeStoreCustomerSessions } from "@/lib/customer-auth";
import { cancelStoreSubscriptionIfConfigured } from "@/lib/stripe-cancel";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    if (session.role !== "OWNER") {
      return json({ error: "Only the store owner can request store closure." }, 403);
    }
    const canceled = await cancelStoreSubscriptionIfConfigured(session.storeId);
    if (!canceled.ok) return json({ error: canceled.error }, 502);
    const closedAt = await withTransaction(async () => {
      await sql(
        `update stores set closed_at = coalesce(closed_at, now()) where id = $1`,
        [session.storeId],
      );
      await sql(
        `insert into store_closure_requests (store_id, requested_by, status, note, completed_at)
         values ($1, $2, 'COMPLETED', 'Store closure requested by the owner.', now())`,
        [session.storeId, session.userSub],
      );
      await sql(`select app_private.close_store_staff_access($1::uuid)`, [session.storeId]);
      await revokeStoreCustomerSessions(session.storeId);
      const closed = await sqlOne<{ closed_at: string | null }>(
        `select closed_at::text from stores where id = $1`,
        [session.storeId],
      );
      return closed?.closed_at ?? null;
    });
    return json({
      ok: true,
      status: "COMPLETED",
      closedAt,
      message: "The store is closed. You can delete your login now.",
    });
  });
}
