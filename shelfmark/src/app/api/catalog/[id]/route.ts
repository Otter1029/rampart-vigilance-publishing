// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, withSession } from "@/lib/auth";
import { estimateOnlineNet } from "@/lib/buyback";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, isUuid, json, readJson, text } from "@/lib/http";
import { adjustQuantity, allocateOnlineSku, writeLedger } from "@/lib/inventory";

export const dynamic = "force-dynamic";

const CHANNELS = new Set(["AMZ", "EBY", "ABE"]);
const GRADES = new Set(["NEW", "LN", "VG", "G", "A", "REJECT_DONATE"]);

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Item not found in this store." }, 404);
    const current = await sqlOne<{
      id: string;
      qty_on_hand: number;
      retail_price_cents: number | null;
      online_status: string;
      online_sku: string | null;
      online_channels: string[];
      item_type: string;
      cover_url: string | null;
    }>(
      `select id, qty_on_hand, retail_price_cents, online_status, online_sku, online_channels, item_type, cover_url
       from catalog_items where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    if (!current) return json({ error: "Item not found in this store." }, 404);
    const body = await readJson(request);
    if ((body.cost_cents !== undefined || body.retail_price_cents !== undefined || body.online_list_price_cents !== undefined) && !canApprove(session.role)) {
      return json({ error: "Only an owner or manager can change item prices or costs." }, 403);
    }

    if (body.action === "adjust" || body.action === "sold") {
      const delta = body.action === "sold" ? -1 : intOrNull(body.delta) ?? 0;
      if (delta === 0) return json({ error: "Quantity cannot go below zero." }, 400);
      const next = await adjustQuantity(session.store.id, id, delta);
      if (next === null) return json({ error: "Quantity cannot go below zero." }, 400);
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

    if (body.qty_on_hand !== undefined) {
      const wanted = intOrNull(body.qty_on_hand);
      if (wanted === null || wanted < 0) return json({ error: "Quantity on hand must be zero or more." }, 400);
      const delta = wanted - current.qty_on_hand;
      if (delta !== 0) {
        const next = await adjustQuantity(session.store.id, id, delta);
        if (next === null) return json({ error: "Quantity cannot go below zero." }, 400);
        await writeLedger({
          storeId: session.store.id,
          itemId: id,
          delta,
          after: next,
          reason: "ADJUSTMENT",
          actor: session.identity.sub,
          notes: "Edited quantity on hand",
        });
      }
    }
    if (body.reorder_point !== undefined) {
      const reorder = intOrNull(body.reorder_point);
      if (reorder === null || reorder < 0) return json({ error: "Reorder point must be zero or more." }, 400);
      await sql(
        `update catalog_items set reorder_point = $3, updated_at = now() where store_id = $1 and id = $2`,
        [session.store.id, id, reorder],
      );
    }

    const grade = text(body.condition_grade);
    if (grade) {
      if (!GRADES.has(grade)) return json({ error: "Unknown condition grade." }, 400);
      if (current.item_type === "book_used" && grade === "NEW") return json({ error: "Used books need a used condition grade." }, 400);
    }

    const retail = body.retail_price_cents === undefined ? current.retail_price_cents : intOrNull(body.retail_price_cents);
    const onlineEligible = body.online_eligible === undefined ? undefined : body.online_eligible === true;
    const channel = text(body.online_channel).toUpperCase() || current.online_channels?.[0] || "";
    let estimated = intOrNull(body.estimated_online_net_cents);
    let onlineSku = current.online_sku;
    const onlinePrice = intOrNull(body.online_list_price_cents) ?? retail;
    if (onlineEligible) {
      if (!CHANNELS.has(channel)) return json({ error: "Choose one online channel: Amazon, eBay, or AbeBooks." }, 400);
      estimated = estimated ?? (onlinePrice === null ? null : estimateOnlineNet(onlinePrice));
      if (estimated === null || estimated < 800) return json({ error: "Online sale needs an estimated net of at least $8.00." }, 400);
      if (onlinePrice === null) return json({ error: "Set an online list price before marking the item eligible." }, 400);
      if (!onlineSku || !onlineSku.startsWith(`TPP-${channel}-`)) {
        onlineSku = await allocateOnlineSku(session.store.id, channel as "AMZ" | "EBY" | "ABE");
      }
    }

    if (body.square_variation_id !== undefined) {
      const variationId = text(body.square_variation_id);
      if (variationId) {
        const taken = await sqlOne<{ id: string }>(
          `select id from catalog_items where store_id = $1 and square_variation_id = $2 and id <> $3`,
          [session.store.id, variationId, id],
        );
        if (taken) return json({ error: "That Square item is already linked to another item in this store." }, 409);
      }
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
         online_status = case when $12 = true then 'DRAFT_READY' when $12 = false then 'IN_STORE_ONLY' else online_status end,
         online_channels = case when $12 = true then $14::text[] when $12 = false then '{}' else online_channels end,
         online_sku = case when $12 = true then $15 when $12 = false then online_sku else online_sku end,
         online_list_price_cents = case when $12 = true then $16 when $12 = false then online_list_price_cents else coalesce($16, online_list_price_cents) end,
         image_urls = case when cover_url is not null and cardinality(image_urls) = 0 then array[cover_url] else image_urls end,
         square_variation_id = case when $17::boolean then $18 else square_variation_id end,
         updated_at = now()
       where store_id = $1 and id = $2`,
      [
        session.store.id,
        id,
        text(body.title) || null,
        text(body.author) || null,
        grade || null,
        text(body.shelf_section) || null,
        text(body.shelf_bin) || null,
        intOrNull(body.cost_cents),
        retail,
        text(body.notes) || null,
        text(body.condition_notes) || null,
        onlineEligible ?? null,
        estimated,
        onlineEligible ? [channel] : [],
        onlineSku,
        onlinePrice,
        body.square_variation_id !== undefined,
        text(body.square_variation_id) || null,
      ],
    );
    const item = await sqlOne(`select * from catalog_items where store_id = $1 and id = $2`, [session.store.id, id]);
    return json({ item });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
