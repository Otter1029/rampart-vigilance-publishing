// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { requireStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const announcements = await sql(
    `select id, kind, title, body, starts_at, ends_at, is_public, created_at
       from store_announcements where store_id = $1 order by created_at desc limit 40`,
    [session.store.id],
  );
  return json({ announcements });
}

export async function POST(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can post a store announcement." }, 403);
  const body = await readJson(request);
  const kind = text(body.kind).toUpperCase();
  if (!["CLOSURE", "EVENT", "GENERAL"].includes(kind)) return json({ error: "Choose closure, event, or general." }, 400);
  const title = text(body.title);
  const detail = text(body.body);
  if (!title || !detail) return json({ error: "Add a title and the announcement text." }, 400);
  const row = await sqlOne(
    `insert into store_announcements (store_id, kind, title, body, is_public)
     values ($1,$2,$3,$4,$5)
     returning id, kind, title, body, is_public, created_at`,
    [session.store.id, kind, title, detail, body.is_public !== false],
  );
  return json({ announcement: row }, 201);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
