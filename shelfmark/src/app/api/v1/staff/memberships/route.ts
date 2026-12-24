// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { json } from "@/lib/http";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const members = await sql<{ user_sub: string; display_name: string | null; role: string; email: string | null }>(
      `select m.user_sub, m.display_name, m.role, a.email
         from store_memberships m
         left join staff_accounts a on a.user_sub = m.user_sub
        where m.store_id = $1
        order by case m.role when 'OWNER' then 0 when 'CO_OWNER_MANAGER' then 1 else 2 end, m.display_name nulls last`,
      [session.storeId],
    );
    return json({
      members: members.map((member) => ({
        user_sub: member.user_sub,
        display_name: member.display_name || "Team member",
        role: member.role,
        email: member.email,
        signed_in: member.user_sub === session.userSub,
      })),
      signed_in_sub: session.userSub,
    });
  });
}
