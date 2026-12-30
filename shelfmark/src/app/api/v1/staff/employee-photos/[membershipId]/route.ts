// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { asBuffer } from "@/lib/employee-files";
import { isUuid } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const PHOTO_HEADERS = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'",
};

export async function GET(request: Request, context: { params: Promise<{ membershipId: string }> }) {
  return withStaffStore(request, false, async (session) => {
    const { membershipId } = await context.params;
    if (!isUuid(membershipId)) return new Response("Not found", { status: 404, headers: PHOTO_HEADERS });
    const row = await sqlOne<{ photo_mime: string | null; photo_data: unknown }>(
      `select photo_mime, photo_data from store_memberships where id = $1 and store_id = $2`,
      [membershipId, session.storeId],
    );
    const bytes = asBuffer(row?.photo_data);
    if (!row?.photo_mime || !bytes) return new Response("Not found", { status: 404, headers: PHOTO_HEADERS });
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...PHOTO_HEADERS,
        "content-type": row.photo_mime,
      },
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
