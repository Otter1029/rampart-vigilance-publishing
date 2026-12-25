// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text, intOrNull } from "@/lib/http";
import { requireManager, requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["DRAFT", "ACTIVE", "PAUSED", "ENDED", "ARCHIVED"]);

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session) ?? requireManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Campaign not found." }, 404);
    const body = await readJson(request);
    const status = text(body.status);
    if (status && !STATUSES.has(status)) return json({ error: "Unknown campaign status." }, 400);
    const online = intOrNull(body.online_pledges_cents);
    const row = await sqlOne(
      `update fundraiser_campaigns set
         status = coalesce(nullif($3, ''), status),
         goal_cents = coalesce($4, goal_cents),
         online_pledges_cents = coalesce($5, online_pledges_cents),
         round_up_enabled = coalesce($6, round_up_enabled),
         updated_at = now()
       where store_id = $1 and id = $2
       returning *`,
      [session.store.id, id, status, intOrNull(body.goal_cents), online, typeof body.round_up_enabled === "boolean" ? body.round_up_enabled : null],
    );
    if (!row) return json({ error: "Campaign not found." }, 404);
    await sql(`select refresh_fundraiser_milestones($1, $2)`, [session.store.id, id]);
    return json({ campaign: row });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
