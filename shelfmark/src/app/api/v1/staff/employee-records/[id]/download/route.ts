// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { asBuffer, safeDownloadName } from "@/lib/employee-files";
import { isUuid, json } from "@/lib/http";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const ALLOWED = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain"]);

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "That file is not on this store." }, 404);
    const row = await sqlOne<{
      document_name: string | null;
      document_mime_type: string | null;
      document_data: unknown;
    }>(
      `select document_name, document_mime_type, document_data
         from employee_records where id = $1 and store_id = $2`,
      [id, session.storeId],
    );
    const bytes = asBuffer(row?.document_data);
    if (!row || !bytes || !row.document_mime_type || !ALLOWED.has(row.document_mime_type)) {
      return json({ error: "That file is not on this store." }, 404);
    }
    const filename = safeDownloadName(row.document_name, row.document_mime_type);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": row.document_mime_type,
        "content-disposition": `attachment; filename="${filename}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      },
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
