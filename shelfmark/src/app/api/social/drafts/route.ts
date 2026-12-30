// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { withStaff } from "@/lib/staff";
import { defaultCaption, handoffUrl, type HandoffTarget, type ShareKind } from "@/lib/social-share";

export const dynamic = "force-dynamic";

const KINDS = new Set(["NEW_ARRIVAL", "STAFF_PICK", "ANNOUNCEMENT"]);
const TARGETS = new Set(["META", "FACEBOOK", "X", "BUFFER", "WEBHOOK"]);

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const drafts = await sql(
      `select id, source_kind, catalog_item_id, announcement_id, caption, handoff_target, status, created_at
         from store_social_drafts where store_id = $1 order by created_at desc limit 30`,
      [session.store.id],
    );
    return json({ drafts, draft_only: true });
  });
}

export async function POST(request: Request) {
    return withStaff(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const sourceKind = text(body.source_kind).toUpperCase() as ShareKind;
    const target = (text(body.handoff_target).toUpperCase() || "META") as HandoffTarget;
    if (!KINDS.has(sourceKind) || !TARGETS.has(target)) return json({ error: "Choose a share source and a draft handoff." }, 400);
    let title = text(body.title);
    let author = text(body.author) || null;
    const catalogItemId = text(body.catalog_item_id) || null;
    const announcementId = text(body.announcement_id) || null;
    if (catalogItemId) {
      const item = await sqlOne<{ title: string; author: string | null }>(
        `select title, author from catalog_items where store_id = $1 and id = $2`,
        [session.store.id, catalogItemId],
      );
      if (!item) return json({ error: "That title is not in this store." }, 404);
      title = item.title;
      author = item.author;
    }
    if (announcementId) {
      const note = await sqlOne<{ title: string; body: string }>(
        `select title, body from store_announcements where store_id = $1 and id = $2`,
        [session.store.id, announcementId],
      );
      if (!note) return json({ error: "That announcement is not in this store." }, 404);
      title = note.title;
    }
    const caption = text(body.caption) || defaultCaption({
      kind: sourceKind,
      storeName: session.store.display_name,
      title: title || "New from the floor",
      author,
    });
    const draft = await sqlOne(
      `insert into store_social_drafts (store_id, source_kind, catalog_item_id, announcement_id, caption, handoff_target, status, created_by)
       values ($1,$2,$3,$4,$5,$6,'DRAFT',$7)
       returning id, source_kind, caption, handoff_target, status, created_at`,
      [session.store.id, sourceKind, catalogItemId, announcementId, caption, target, session.identity.sub],
    );
    return json({
      draft,
      draft_only: true,
      handoff_url: handoffUrl(target, caption),
      notice: "Draft saved. CypressBound never auto-posts. Open the composer and publish only after you approve the copy.",
    }, 201);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
