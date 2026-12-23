// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { sql, sqlOne } from "./db";
import { ensureStoreReady } from "./seed";

export type StoreRow = {
  id: string;
  slug: string;
  display_name: string;
  legal_entity_name: string;
  square_location_id: string | null;
  square_location_name: string;
  tax_rate_bps: number;
  address: string;
  timezone: string;
  is_flagship: boolean;
};

export type Session = {
  identity: VerifiedIdentity;
  store: StoreRow;
  role: string;
  stores: StoreRow[];
};

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "cache-control": "private, no-store" } });
}

export async function requireSession(request: Request, storeSlug?: string | null): Promise<Session | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  await ensureStoreReady();

  const stores = await sql<StoreRow>(
    `select s.id, s.slug, s.display_name, s.legal_entity_name, s.square_location_id, s.square_location_name,
            s.tax_rate_bps, s.address, s.timezone, s.is_flagship
     from stores s
     join store_memberships m on m.store_id = s.id
     where m.user_sub = $1
     order by s.is_flagship desc, s.display_name`,
    [identity.sub],
  );

  let memberships = stores;
  if (memberships.length === 0) {
    const flagship = await sqlOne<StoreRow>(
      `select id, slug, display_name, legal_entity_name, square_location_id, square_location_name,
              tax_rate_bps, address, timezone, is_flagship
       from stores where is_flagship = true limit 1`,
    );
    if (!flagship) return jsonError("Flagship store is not configured.", 500);
    const owners = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where store_id = $1 and role = 'OWNER'`,
      [flagship.id],
    );
    const role = Number(owners?.n ?? 0) === 0 ? "OWNER" : "CO_OWNER_MANAGER";
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ($1, $2, $3, $4)
       on conflict (user_sub, store_id) do nothing`,
      [identity.sub, flagship.id, role, identity.name || null],
    );
    memberships = [flagship];
  }

  const requested = storeSlug || new URL(request.url).searchParams.get("store");
  const store = memberships.find((row) => row.slug === requested) ?? memberships[0];
  const roleRow = await sqlOne<{ role: string }>(
    `select role from store_memberships where user_sub = $1 and store_id = $2`,
    [identity.sub, store.id],
  );
  return { identity, store, role: roleRow?.role ?? "CLERK", stores: memberships };
}

export function assertWritable(session: Session): Response | null {
  if (session.identity.stage === "preview") {
    return jsonError("Preview is read-only so it cannot change the live store. Use the published app to save inventory.", 403);
  }
  return null;
}

export function canApprove(role: string): boolean {
  return role === "OWNER" || role === "CO_OWNER_MANAGER";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
