// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { DOCUMENT_MAX_BYTES, isRecordType, sniffDocument } from "@/lib/employee-files";
import { isUuid, json, text } from "@/lib/http";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const membershipId = text(new URL(request.url).searchParams.get("membership_id"));
    if (membershipId && !isUuid(membershipId)) return json({ error: "That staff member is not on this store." }, 404);
    const rows = await sql<{
      id: string;
      membership_id: string;
      record_type: string;
      title: string;
      notes: string | null;
      document_name: string | null;
      document_mime_type: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `select id, membership_id, record_type, title, notes, document_name, document_mime_type, created_at, updated_at
         from employee_records
        where store_id = $1
          and ($2 = '' or membership_id = $2::uuid)
        order by created_at desc`,
      [session.storeId, membershipId],
    );
    return json({ records: rows });
  });
}

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const form = await request.formData().catch(() => null);
    const membershipId = text(form?.get("membership_id"));
    const recordType = text(form?.get("record_type"));
    const title = text(form?.get("title"));
    const notes = text(form?.get("notes")).slice(0, 4000);
    if (!membershipId || !isRecordType(recordType) || !title) {
      return json({ error: "Choose a staff member, a record type, and a title." }, 400);
    }
    if (!isUuid(membershipId)) return json({ error: "That staff member is not on this store." }, 404);
    const member = await sqlOne<{ id: string }>(
      `select id from store_memberships where id = $1 and store_id = $2`,
      [membershipId, session.storeId],
    );
    if (!member) return json({ error: "That staff member is not on this store." }, 404);

    let documentName: string | null = null;
    let documentMime: string | null = null;
    let documentData: Buffer | null = null;
    const file = form?.get("document");
    if (file instanceof File && file.size > 0) {
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.length > DOCUMENT_MAX_BYTES) return json({ error: "That file must be 5 MB or smaller." }, 400);
      const mime = sniffDocument(bytes, file.type);
      if (!mime) return json({ error: "Use a PDF, PNG, JPEG, WebP, or plain text file." }, 400);
      documentName = file.name.slice(0, 160);
      documentMime = mime;
      documentData = bytes;
    }

    const saved = await sqlOne<{ id: string }>(
      `insert into employee_records (
         store_id, membership_id, record_type, title, notes, document_name, document_mime_type, document_data, created_by
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       returning id`,
      [session.storeId, membershipId, recordType, title.slice(0, 160), notes || null, documentName, documentMime, documentData, session.userSub],
    );
    return json({ ok: true, id: saved?.id });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
