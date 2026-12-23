// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withTransaction } from "@/lib/db";
import { isUuid, json } from "@/lib/http";
import { requireManager, requireStaff, requireWriter } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ cid: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session) ?? requireManager(session);
  if (blocked) return blocked;
  const { cid } = await context.params;
  if (!isUuid(cid)) return json({ error: "Contribution not found." }, 404);
  await withTransaction(async (query) => {
    await query(`select set_config('app.allow_perk_fulfillment', 'on', true)`);
    await query(
      `update fundraiser_contributions
       set perk_fulfilled_at = now(), perk_fulfilled_by = $3
       where store_id = $1 and id = $2 and perk_fulfilled_at is null`,
      [session.store.id, cid, session.identity.sub],
    );
    await query(`select set_config('app.allow_perk_fulfillment', 'off', true)`);
  });
  return json({ ok: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
