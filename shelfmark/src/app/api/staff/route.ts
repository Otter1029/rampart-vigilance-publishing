// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireOwnerManager } from "@/lib/staff-roles";
import { inviteStaff } from "@/lib/staff-auth";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const members = await sql<{
      user_sub: string;
      display_name: string | null;
      role: string;
      email: string | null;
      status: string | null;
      password_set: boolean | null;
    }>(
      `select m.user_sub, m.display_name, m.role, a.email, a.status,
              (a.password_hash is not null) as password_set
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
        status: member.status || "ACTIVE",
        password_set: Boolean(member.password_set),
        signed_in: member.user_sub === session.userSub,
      })),
    });
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app." }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const action = text(body.action) || "invite";
    if (action === "invite") {
      const invited = await inviteStaff({
        request,
        storeId: session.storeId,
        invitedBy: session.userSub,
        emailRaw: text(body.email),
        displayName: text(body.display_name),
        role: text(body.role),
      });
      if (invited instanceof Response) return invited;
      return json({ ok: true, message: "If that email can join this store, we sent a set-password link." });
    }
    const userSub = text(body.user_sub);
    if (!userSub) return json({ error: "Choose a staff member." }, 400);
    if (action === "role") {
      const role = text(body.role);
      if (role !== "OWNER" && role !== "CO_OWNER_MANAGER" && role !== "CLERK") {
        return json({ error: "Choose owner, manager, or clerk." }, 400);
      }
      const current = await sqlOne<{ role: string }>(
        `select role from store_memberships where store_id = $1 and user_sub = $2`,
        [session.storeId, userSub],
      );
      if (!current) return json({ error: "That staff member was not found." }, 404);
      if (current.role === "OWNER" && role !== "OWNER") {
        const owners = await sqlOne<{ n: string }>(
          `select count(*)::text as n from store_memberships where store_id = $1 and role = 'OWNER'`,
          [session.storeId],
        );
        if (Number(owners?.n ?? 0) < 2) return json({ error: "Keep at least one owner on this store." }, 400);
      }
      await sql(`update store_memberships set role = $3, updated_at = now() where store_id = $1 and user_sub = $2`, [session.storeId, userSub, role]);
      return json({ ok: true });
    }
    if (action === "deactivate") {
      const account = await sqlOne<{ id: string; role: string }>(
        `select a.id, m.role
           from store_memberships m
           left join staff_accounts a on a.user_sub = m.user_sub
          where m.store_id = $1 and m.user_sub = $2`,
        [session.storeId, userSub],
      );
      if (!account) return json({ error: "That staff member was not found." }, 404);
      if (account.role === "OWNER") return json({ error: "Turn off a manager or clerk. Keep the owner signed in." }, 400);
      if (!account.id) return json({ error: "That staff member does not have a sign-in yet." }, 400);
      await sql(`update staff_accounts set status = 'DISABLED', updated_at = now() where id = $1`, [account.id]);
      await sql(`update staff_sessions set revoked_at = now() where account_id = $1 and revoked_at is null`, [account.id]);
      return json({ ok: true });
    }
    return json({ error: "Choose an action." }, 400);
  });
}
