// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { requireIntelligenceSession, requireReorderWriter } from "@/lib/intelligence-access";
import { isUuid, json, readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireIntelligenceSession(request, true);
  if (session instanceof Response) return session;
  const blocked = requireReorderWriter(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Choose a reorder suggestion." }, 400);
  const body = await readJson(request);
  const status = text(body.status).toUpperCase();
  if (status !== "ORDERED" && status !== "DISMISSED" && status !== "OPEN") {
    return json({ error: "Choose ordered, dismissed, or open." }, 400);
  }
  const updated = await sqlOne<{ id: string }>(
    `update reorder_suggestions
        set status = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
      where store_id = $1 and id = $2
      returning id`,
    [session.storeId, id, status, session.userSub],
  );
  if (!updated) return json({ error: "That reorder suggestion is not available to this store." }, 404);
  return json({ ok: true, status });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
