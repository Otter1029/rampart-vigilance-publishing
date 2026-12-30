// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { isRecordType } from "@/lib/employee-files";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "That record is not on this store." }, 404);
    const row = await sqlOne(
      `select id, membership_id, record_type, title, notes, document_name, document_mime_type, created_at, updated_at
         from employee_records where id = $1 and store_id = $2`,
      [id, session.storeId],
    );
    if (!row) return json({ error: "That record is not on this store." }, 404);
    return json({ record: row });
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "That record is not on this store." }, 404);
    const body = await readJson(request);
    const current = await sqlOne<{ id: string; title: string; notes: string | null; record_type: string }>(
      `select id, title, notes, record_type from employee_records where id = $1 and store_id = $2`,
      [id, session.storeId],
    );
    if (!current) return json({ error: "That record is not on this store." }, 404);
    const title = body.title === undefined ? current.title : text(body.title);
    const notes = body.notes === undefined ? current.notes : text(body.notes).slice(0, 4000) || null;
    const recordType = body.record_type === undefined ? current.record_type : text(body.record_type);
    if (!title || !isRecordType(recordType)) return json({ error: "Use a title and a known record type." }, 400);
    await sql(
      `update employee_records
          set title = $3, notes = $4, record_type = $5, updated_at = now()
        where id = $1 and store_id = $2`,
      [id, session.storeId, title.slice(0, 160), notes, recordType],
    );
    return json({ ok: true });
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "That record is not on this store." }, 404);
    const removed = await sqlOne<{ id: string }>(
      `delete from employee_records where id = $1 and store_id = $2 returning id`,
      [id, session.storeId],
    );
    if (!removed) return json({ error: "That record is not on this store." }, 404);
    return json({ ok: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
