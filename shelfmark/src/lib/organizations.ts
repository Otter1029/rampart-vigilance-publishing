// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "./auth";
import { sql, sqlOne } from "./db";
import { json, isUuid } from "./http";
import type { StaffStoreSession } from "./staff-store";

export type TransferStatus = "DRAFT" | "IN_TRANSIT" | "RECEIVED" | "CANCELED";

export function requireManager(session: StaffStoreSession): Response | null {
  if (!canApprove(session.role)) {
    return json({ error: "Only an owner or manager can manage store groups and transfers." }, 403);
  }
  return null;
}

export function requireUuid(value: string, label = "id"): Response | null {
  if (!isUuid(value)) return json({ error: `Send a valid ${label}.`, code: "INVALID_UUID" }, 400);
  return null;
}

export async function organizationForStore(storeId: string) {
  return sqlOne<{
    id: string;
    org_name: string;
    slug: string;
    owner_sub: string;
    shared_loyalty_enabled: boolean;
  }>(
    `select o.id, o.org_name, o.slug, o.owner_sub, o.shared_loyalty_enabled
       from store_organizations o
       join organization_stores os on os.organization_id = o.id
      where os.store_id = $1`,
    [storeId],
  );
}

export async function listOrganizationStores(organizationId: string) {
  const directory = await sql<{
    store_id: string;
    branch_label: string | null;
    is_primary: boolean;
    display_name: string;
    slug: string;
  }>(
    `select store_id, branch_label, is_primary, display_name, slug
       from app_private.organization_store_directory($1::uuid)`,
    [organizationId],
  );
  if (directory.length > 0) return directory;
  return sql(
    `select os.store_id,
            os.branch_label,
            os.is_primary,
            coalesce(s.display_name, os.branch_label, 'Branch') as display_name,
            coalesce(s.slug, '') as slug
       from organization_stores os
       left join stores s on s.id = os.store_id
      where os.organization_id = $1
      order by os.is_primary desc, coalesce(s.display_name, os.branch_label)`,
    [organizationId],
  );
}

export async function listTransfers(organizationId: string) {
  return sql<{
    id: string;
    from_store_id: string;
    to_store_id: string;
    status: TransferStatus;
    transfer_ref: string | null;
    notes: string | null;
    created_by: string | null;
    shipped_at: string | null;
    received_at: string | null;
    created_at: string;
  }>(
    `select id, from_store_id, to_store_id, status, transfer_ref, notes, created_by,
            shipped_at::text, received_at::text, created_at::text
       from inter_store_transfers
      where organization_id = $1
      order by created_at desc`,
    [organizationId],
  );
}

export async function transferForOrg(organizationId: string, transferId: string) {
  return sqlOne<{
    id: string;
    organization_id: string;
    from_store_id: string;
    to_store_id: string;
    status: TransferStatus;
  }>(
    `select id, organization_id, from_store_id, to_store_id, status
       from inter_store_transfers
      where id = $1 and organization_id = $2`,
    [transferId, organizationId],
  );
}

export async function storesShareOrganization(organizationId: string, fromStoreId: string, toStoreId: string): Promise<boolean> {
  const row = await sqlOne<{ n: string }>(
    `select count(*)::text as n
       from organization_stores
      where organization_id = $1 and store_id in ($2, $3)`,
    [organizationId, fromStoreId, toStoreId],
  );
  return Number(row?.n ?? 0) === 2;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
