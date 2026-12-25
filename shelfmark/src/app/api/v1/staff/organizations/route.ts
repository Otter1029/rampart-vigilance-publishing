// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { listOrganizationStores, organizationForStore, requireManager } from "@/lib/organizations";
import { requireSameOrigin } from "@/lib/request-guard";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaffStore(request, false, async (session) => {
    const organization = await organizationForStore(session.storeId);
    if (!organization) return json({ organization: null, stores: [] });
    return json({
      organization,
      stores: await listOrganizationStores(organization.id),
      can_manage: session.role === "OWNER" || session.role === "CO_OWNER_MANAGER",
    });
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
    return withStaffStore(request, true, async (session) => {
    const blocked = requireManager(session);
    if (blocked) return blocked;
    const existing = await organizationForStore(session.storeId);
    const body = await readJson(request);
    const linkStoreId = text(body.store_id);
    if (linkStoreId) {
      if (!isUuid(linkStoreId)) return json({ error: "Send a valid store_id.", code: "INVALID_UUID" }, 400);
      if (!existing) return json({ error: "Create a store group before linking another branch." }, 409);
      const membership = await sqlOne<{ role: string }>(
        `select role from store_memberships where user_sub = $1 and store_id = $2`,
        [session.userSub, linkStoreId],
      );
      if (!membership || (membership.role !== "OWNER" && membership.role !== "CO_OWNER_MANAGER")) {
        return json({ error: "Only an owner or manager of that store can add it to the group." }, 403);
      }
      const already = await sqlOne<{ grouped: boolean }>(`select app_private.store_grouped($1) as grouped`, [linkStoreId]);
      if (already?.grouped) return json({ error: "That store already belongs to a store group." }, 409);
      const branch = await sqlOne<{ display_name: string }>(`select display_name from stores where id = $1`, [linkStoreId]);
      await sql(
        `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
         values ($1,$2,$3,false)`,
        [existing.id, linkStoreId, branch?.display_name ?? "Branch"],
      );
      return json({ organization: existing, stores: await listOrganizationStores(existing.id) });
    }
    if (existing) return json({ error: "This store already belongs to a store group." }, 409);
    const orgName = text(body.org_name) || session.displayName;
    const slug = (text(body.slug) || session.storeSlug).toLowerCase();
    if (!orgName || !/^[a-z0-9-]+$/.test(slug)) {
      return json({ error: "Store group name and web address are required." }, 400);
    }
    const taken = await sqlOne<{ taken: boolean }>(`select app_private.organization_slug_taken($1) as taken`, [slug]);
    if (taken?.taken) return json({ error: "That store group web address is already in use." }, 409);
    const organizationId = randomUUID();
    await sql(
      `insert into store_organizations (id, org_name, slug, owner_sub, shared_loyalty_enabled)
       values ($1,$2,$3,$4,true)`,
      [organizationId, orgName, slug, session.userSub],
    );
    await sql(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,$3,true)`,
      [organizationId, session.storeId, session.displayName],
    );
    const organization = await organizationForStore(session.storeId);
    if (!organization) return json({ error: "Could not create the store group." }, 500);
    return json({ organization, stores: await listOrganizationStores(organization.id) });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
