// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { asBuffer } from "@/lib/employee-files";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ membershipId: string }> }) {
  return withStaffStore(request, false, async (session) => {
    const { membershipId } = await context.params;
    const row = await sqlOne<{ photo_mime: string | null; photo_data: unknown }>(
      `select photo_mime, photo_data from store_memberships where id = $1 and store_id = $2`,
      [membershipId, session.storeId],
    );
    const bytes = asBuffer(row?.photo_data);
    if (!row?.photo_mime || !bytes) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": row.photo_mime,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
