// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession } from "@/lib/auth";
import { estimateOnlineNet } from "@/lib/buyback";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, json, readJson, text } from "@/lib/http";
import { writeLedger } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  const current = await sqlOne<{ id: string; qty_on_hand: number; retail_price_cents: number | null; online_status: string }>(
    `select id, qty_on_hand, retail_price_cents, online_status from catalog_items where store_id = $1 and id = $2`,
    [session.store.id, id],
  );
  if (!current) return json({ error: "Item not found in this store." }, 404);
  const body = await readJson(request);

  if (body.action === "adjust" || body.action === "sold") {
    const delta = body.action === "sold" ? -1 : intOrNull(body.delta) ?? 0;
    const next = current.qty_on_hand + delta;
    if (delta === 0 || next < 0) return json({ error: "Quantity cannot go below zero." }, 400);
    await sql(`update catalog_items set qty_on_hand = $3, updated_at = now() where store_id = $1 and id = $2`, [session.store.id, id, next]);
    await writeLedger({
      storeId: session.store.id,
      itemId: id,
      delta,
      after: next,
      reason: body.action === "sold" ? "SALE_IN_STORE" : "ADJUSTMENT",
      actor: session.identity.sub,
    });
    if (body.action === "sold" && next === 0 && current.online_status === "LISTED_LIVE") {
      await sql(`update catalog_items set online_status = 'DELIST_REQUIRED', updated_at = now() where store_id = $1 and id = $2`, [session.store.id, id]);
    }
    const item = await sqlOne(`select * from catalog_items where store_id = $1 and id = $2`, [session.store.id, id]);
    return json({ item });
  }

  const retail = body.retail_price_cents === undefined ? current.retail_price_cents : intOrNull(body.retail_price_cents);
  const onlineEligible = body.online_eligible === undefined ? undefined : body.online_eligible === true;
  let estimated = intOrNull(body.estimated_online_net_cents);
  if (onlineEligible) {
    estimated = estimated ?? (retail === null ? null : estimateOnlineNet(retail));
    if (estimated === null || estimated < 800) return json({ error: "Online sale needs an estimated net of at least $8.00." }, 400);
  }

  await sql(
    `update catalog_items set
       title = coalesce($3, title),
       author = coalesce($4, author),
       condition_grade = coalesce($5, condition_grade),
       shelf_section = coalesce($6, shelf_section),
       shelf_bin = coalesce($7, shelf_bin),
       cost_cents = coalesce($8, cost_cents),
       retail_price_cents = coalesce($9, retail_price_cents),
       notes = coalesce($10, notes),
       condition_notes = coalesce($11, condition_notes),
       online_eligible = coalesce($12, online_eligible),
       estimated_online_net_cents = case when $12 = true then $13 when $12 = false then estimated_online_net_cents else estimated_online_net_cents end,
       online_status = case when $12 = true then 'FLAGGED_FOR_DRAFT' when $12 = false then 'IN_STORE_ONLY' else online_status end,
       updated_at = now()
     where store_id = $1 and id = $2`,
    [
      session.store.id,
      id,
      text(body.title) || null,
      text(body.author) || null,
      text(body.condition_grade) || null,
      text(body.shelf_section) || null,
      text(body.shelf_bin) || null,
      intOrNull(body.cost_cents),
      retail,
      text(body.notes) || null,
      text(body.condition_notes) || null,
      onlineEligible ?? null,
      estimated,
    ],
  );
  const item = await sqlOne(`select * from catalog_items where store_id = $1 and id = $2`, [session.store.id, id]);
  return json({ item });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
