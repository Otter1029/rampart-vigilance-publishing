// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { prepareEmployeePhoto } from "@/lib/employee-files";
import { isUuid, json, text } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

async function membershipInStore(storeId: string, membershipId: string) {
  return sqlOne<{ id: string; user_sub: string }>(
    `select id, user_sub from store_memberships where id = $1 and store_id = $2`,
    [membershipId, storeId],
  );
}

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    const form = await request.formData().catch(() => null);
    const membershipId = text(form?.get("membership_id"));
    const title = text(form?.get("job_title")).slice(0, 80);
    const file = form?.get("photo");
    if (!membershipId) return json({ error: "Choose a staff member." }, 400);
    if (!isUuid(membershipId)) return json({ error: "That staff member is not on this store." }, 404);
    const member = await membershipInStore(session.storeId, membershipId);
    if (!member) return json({ error: "That staff member is not on this store." }, 404);
    const own = member.user_sub === session.userSub;
    if (!canApprove(session.role) && !own) {
      return json({ error: "Only an owner or manager can change another person's photo." }, 403);
    }
    if (title && canApprove(session.role)) {
      await sql(`update store_memberships set job_title = $3, updated_at = now() where id = $1 and store_id = $2`, [
        membershipId,
        session.storeId,
        title,
      ]);
    }
    if (file instanceof File) {
      try {
        const photo = await prepareEmployeePhoto(Buffer.from(await file.arrayBuffer()));
        await sql(
          `update store_memberships set photo_mime = $3, photo_data = $4, updated_at = now() where id = $1 and store_id = $2`,
          [membershipId, session.storeId, photo.mime, photo.data],
        );
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Could not save that photo." }, 400);
      }
    } else if (!title) {
      return json({ error: "Choose a PNG, JPEG, or WebP photo." }, 400);
    }
    return json({ ok: true, photo_url: `/api/v1/staff/employee-photos/${membershipId}` });
  });
}

export async function DELETE(request: Request) {
  return withStaffStore(request, true, async (session) => {
    const membershipId = text(new URL(request.url).searchParams.get("membership_id"));
    if (!membershipId) return json({ error: "Choose a staff member." }, 400);
    if (!isUuid(membershipId)) return json({ error: "That staff member is not on this store." }, 404);
    const member = await membershipInStore(session.storeId, membershipId);
    if (!member) return json({ error: "That staff member is not on this store." }, 404);
    if (!canApprove(session.role) && member.user_sub !== session.userSub) {
      return json({ error: "Only an owner or manager can remove another person's photo." }, 403);
    }
    await sql(
      `update store_memberships set photo_mime = null, photo_data = null, updated_at = now() where id = $1 and store_id = $2`,
      [membershipId, session.storeId],
    );
    return json({ ok: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
