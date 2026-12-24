// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireIdentity } from "../../../../../../cursor/identity";
import { sql } from "@/lib/db";
import { signedInEmail } from "@/lib/flagship-owners";
import { json } from "@/lib/http";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const identity = await requireIdentity(request);
    const viewerEmail = identity instanceof Response ? "" : signedInEmail(identity.email);
    const members = await sql<{ user_sub: string; display_name: string | null; role: string }>(
      `select user_sub, display_name, role
         from store_memberships
        where store_id = $1
        order by case role when 'OWNER' then 0 when 'CO_OWNER_MANAGER' then 1 else 2 end, display_name nulls last`,
      [session.storeId],
    );
    return json({
      members: members.map((member) => ({
        user_sub: member.user_sub,
        display_name: member.display_name || "Team member",
        role: member.role,
        email: member.user_sub === session.userSub ? viewerEmail || null : null,
        signed_in: member.user_sub === session.userSub,
      })),
      signed_in_sub: session.userSub,
    });
  });
}
