// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { json } from "@/lib/http";
import { listOrganizationStores, organizationForStore } from "@/lib/organizations";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaffStore(request);
  if (session instanceof Response) return session;
  const organization = await organizationForStore(session.storeId);
  if (!organization) return json({ organization: null, stores: [], transfers: { open: 0, received: 0 } });
  const stores = await listOrganizationStores(organization.id);
  const counts = await sql<{ status: string; n: string }>(
    `select status, count(*)::text as n
       from inter_store_transfers
      where organization_id = $1
      group by status`,
    [organization.id],
  );
  const byStatus = Object.fromEntries(counts.map((row) => [row.status, Number(row.n)]));
  return json({
    organization,
    stores,
    transfers: {
      draft: byStatus.DRAFT ?? 0,
      in_transit: byStatus.IN_TRANSIT ?? 0,
      received: byStatus.RECEIVED ?? 0,
      canceled: byStatus.CANCELED ?? 0,
      open: (byStatus.DRAFT ?? 0) + (byStatus.IN_TRANSIT ?? 0),
    },
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
