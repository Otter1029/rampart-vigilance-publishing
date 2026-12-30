// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { canIdentityClaimFlagship, signedInEmail } from "./flagship-owners";
import { flagshipIsOpen, flagshipStoreStatus } from "./onboarding-flagship";
import { ensureStoreReady } from "./seed";
import { listPendingStaffInvites, resolveRequestIdentity, type RequestIdentity } from "./staff-auth";
import { runWithTenant } from "./tenant-context";

export type StoreRow = {
  id: string;
  slug: string;
  display_name: string;
  legal_entity_name: string;
  square_location_id: string | null;
  square_location_name: string;
  tax_rate_bps: number;
  square_tax_name: string;
  address: string;
  timezone: string;
  is_flagship: boolean;
};

export type Session = {
  identity: RequestIdentity;
  store: StoreRow;
  role: string;
  stores: StoreRow[];
};

function jsonError(message: string, status: number, extra?: Record<string, unknown>): Response {
  return Response.json({ error: message, ...extra }, { status, headers: { "cache-control": "private, no-store" } });
}

const STORE_SELECT = `s.id, s.slug, s.display_name, s.legal_entity_name, s.square_location_id, s.square_location_name,
            s.tax_rate_bps, s.square_tax_name, s.address, s.timezone, s.is_flagship`;

export async function requireSession(request: Request, storeSlug?: string | null): Promise<Session | Response> {
  await ensureStoreReady();
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return identity;
  const viewerEmail = signedInEmail(identity.email);
  const viewerName = (identity.name ?? "").trim();

  return runWithTenant({ userSub: identity.sub, storeId: null, role: null }, async () => {
    const stores = await sql<StoreRow>(
      `select ${STORE_SELECT}
       from stores s
       join store_memberships m on m.store_id = s.id
       where m.user_sub = $1
         and coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
         and s.closed_at is null
       order by s.is_flagship desc, s.display_name`,
      [identity.sub],
    );

    if (stores.length === 0) {
      if (!viewerEmail) {
        return jsonError("Sign in with a verified store account.", 401, {
          needsSignIn: true,
          viewerEmail: "",
          viewerName,
        });
      }
      const invites = await listPendingStaffInvites(identity.sub);
      if (invites.length > 0) {
        return jsonError("Accept a store invite to continue.", 403, {
          pendingInvites: true,
          invites,
          viewerEmail,
          viewerName,
        });
      }
      const flagship = await flagshipStoreStatus();
      return jsonError("No store membership. Create a store to continue.", 403, {
        onboarding: true,
        flagshipOpen: flagshipIsOpen(flagship),
        canClaimFlagship: canIdentityClaimFlagship(identity),
        viewerEmail,
        viewerName,
      });
    }

    const requested = storeSlug || new URL(request.url).searchParams.get("store");
    const store = requested ? stores.find((row) => row.slug === requested) : stores[0];
    if (!store) return jsonError("That store is not available to this account.", 403);
    const roleRow = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2 and coalesce(access_status, 'ACTIVE') = 'ACTIVE'`,
      [identity.sub, store.id],
    );
    if (!roleRow) return jsonError("That store is not available to this account.", 403);
    return { identity, store, role: roleRow.role, stores };
  });
}

export async function withSession(
  request: Request,
  handler: (session: Session) => Promise<Response>,
  storeSlug?: string | null,
): Promise<Response> {
  const session = await requireSession(request, storeSlug);
  if (session instanceof Response) return session;
  return runWithTenant(
    { userSub: session.identity.sub, storeId: session.store.id, role: session.role },
    () => handler(session),
  );
}

export function localDevIdentity(): boolean {
  return process.env.NODE_ENV !== "production" && !(process.env.CURSOR_APP_ID ?? "").trim() && !(process.env.VERCEL ?? "").trim();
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
