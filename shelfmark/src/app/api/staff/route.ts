// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireOwnerManager } from "@/lib/staff-roles";
import { accountLinkAllowed, createStaffHandoffLink, inviteStaff } from "@/lib/staff-auth";
import { staffDisplayName, usableStaffName } from "@/lib/staff-display";
import { staffEmailDeliveryEnabled } from "@/lib/staff-origin";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

async function ownerCount(storeId: string): Promise<number> {
  const owners = await sqlOne<{ n: string }>(
    `select count(*)::text as n from store_memberships
      where store_id = $1 and role = 'OWNER' and coalesce(access_status, 'ACTIVE') = 'ACTIVE'`,
    [storeId],
  );
  return Number(owners?.n ?? 0);
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const manager = session.role === "OWNER" || session.role === "CO_OWNER_MANAGER";
    if (session.role !== "CLERK" && !manager) {
      return json({ error: "Staff access is required." }, 403);
    }
    const members = await sql<{
      id: string;
      user_sub: string;
      membership_name: string | null;
      account_name: string | null;
      role: string;
      email: string | null;
      status: string | null;
      password_set: boolean | null;
      job_title: string | null;
      photo_mime: string | null;
    }>(
      `select m.id, m.user_sub, m.display_name as membership_name, a.display_name as account_name, m.role, a.email,
              coalesce(m.access_status, 'ACTIVE') as status,
              (a.password_set_at is not null) as password_set,
              m.job_title, m.photo_mime
         from store_memberships m
         left join staff_accounts a on a.user_sub = m.user_sub
        where m.store_id = $1
        order by case m.role when 'OWNER' then 0 when 'CO_OWNER_MANAGER' then 1 else 2 end, m.display_name nulls last`,
      [session.storeId],
    );
    const visible = [];
    for (const member of members) {
      visible.push({
        membership_id: member.id,
        user_sub: member.user_sub,
        display_name: staffDisplayName(usableStaffName(member.account_name) || member.membership_name, member.email),
        role: member.role,
        email: manager ? member.email : null,
        status: member.status || "ACTIVE",
        password_set: Boolean(member.password_set),
        signed_in: member.user_sub === session.userSub,
        job_title: member.job_title,
        photo_url: member.photo_mime ? `/api/v1/staff/employee-photos/${member.id}?store=${encodeURIComponent(session.storeSlug)}` : null,
        can_issue_link: manager ? await accountLinkAllowed({
          callerSub: session.userSub,
          callerRole: session.role,
          targetSub: member.user_sub,
          storeId: session.storeId,
          issueKind: "handoff",
        }) : false,
      });
    }
    return json({
      members: visible,
      emailDelivery: staffEmailDeliveryEnabled(),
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
        callerRole: session.role,
        emailRaw: text(body.email),
        displayName: text(body.display_name),
        role: text(body.role),
      });
      if (invited instanceof Response) return invited;
      if (invited.existingAccount) {
        return json({
          ok: true,
          message: invited.passwordSet
            ? "That person already has a CypressBound password. They can sign in and accept this store invite."
            : "That person already has a CypressBound account. They can sign in and accept this store invite.",
        });
      }
      if (invited.path) {
        return json({
          ok: true,
          path: invited.path,
          message: "Email isn't set up yet. Copy this link and give it to them in person or by text.",
        });
      }
      return json({ ok: true, message: "If that email can join this store, we sent a set-password link." });
    }
    const userSub = text(body.user_sub);
    if (!userSub) return json({ error: "Choose a staff member." }, 400);
    const current = await sqlOne<{ role: string; access_status: string }>(
      `select role, coalesce(access_status, 'ACTIVE') as access_status
         from store_memberships where store_id = $1 and user_sub = $2`,
      [session.storeId, userSub],
    );
    if (!current) {
      if (action === "handoff") return json({ error: "You cannot make a password link for that account." }, 403);
      return json({ error: "That staff member was not found." }, 404);
    }

    if (action === "handoff") {
      const link = await createStaffHandoffLink({
        storeId: session.storeId,
        userSub,
        callerSub: session.userSub,
        callerRole: session.role,
      });
      if (link instanceof Response) return link;
      return json({
        ok: true,
        path: link.path,
        message: staffEmailDeliveryEnabled()
          ? "Copy this one-time link and hand it over in person."
          : "Email isn't set up yet. Copy this link and give it to them in person or by text.",
      });
    }

    if (action === "role") {
      const role = text(body.role);
      if (role === "OWNER") return json({ error: "Owner access cannot be granted from this screen." }, 400);
      if (role !== "CO_OWNER_MANAGER" && role !== "CLERK") {
        return json({ error: "Choose manager or clerk." }, 400);
      }
      if (current.role === "OWNER") return json({ error: "Keep the owner role on this store." }, 400);
      if (userSub === session.userSub && session.role !== "OWNER") {
        return json({ error: "You cannot change your own role." }, 400);
      }
      if (current.access_status !== "ACTIVE") {
        return json({ error: "Turn access back on before changing that role." }, 400);
      }
      await sql(`update store_memberships set role = $3, updated_at = now() where store_id = $1 and user_sub = $2`, [session.storeId, userSub, role]);
      await sql(`select app_private.sync_staff_pin_membership($1, $2, true)`, [userSub, role]);
      await sql(`select app_private.staff_revoke_store_access($1, $2::uuid)`, [userSub, session.storeId]);
      return json({ ok: true });
    }

    if (action === "deactivate") {
      if (current.role === "OWNER") return json({ error: "Turn off a manager or clerk. Keep the owner signed in." }, 400);
      if (userSub === session.userSub) return json({ error: "You cannot turn off your own access." }, 400);
      if (current.role === "OWNER" && (await ownerCount(session.storeId)) < 2) {
        return json({ error: "Keep at least one owner on this store." }, 400);
      }
      await sql(
        `update store_memberships set access_status = 'DISABLED', updated_at = now()
          where store_id = $1 and user_sub = $2 and role <> 'OWNER'`,
        [session.storeId, userSub],
      );
      await sql(`select app_private.sync_staff_pin_membership($1, $2, false)`, [userSub, current.role]);
      await sql(`select app_private.staff_revoke_store_access($1, $2::uuid)`, [userSub, session.storeId]);
      return json({ ok: true });
    }

    if (action === "reactivate") {
      if (session.role !== "OWNER" && session.role !== "CO_OWNER_MANAGER") {
        return json({ error: "Only an owner or manager can turn access back on." }, 403);
      }
      const restored = await sqlOne<{ result: string }>(
        `select app_private.staff_restore_store_access($1, $2::uuid) as result`,
        [userSub, session.storeId],
      );
      if (restored?.result === "owner") return json({ error: "Keep the owner role on this store." }, 400);
      if (restored?.result !== "ok") return json({ error: "That staff member is not turned off." }, 400);
      await sql(`select app_private.sync_staff_pin_membership($1, $2, true)`, [userSub, current.role]);
      return json({ ok: true, message: "Access is back on for this store." });
    }

    return json({ error: "Choose an action." }, 400);
  });
}
