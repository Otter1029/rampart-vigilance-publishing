// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { ensureStoreReady } from "./seed";
import { resolveRequestIdentity, staffAccessAllowed } from "./staff-auth";
import { apiFail, csrfOk, jsonContentType } from "./api-v1";
import { runWithTenant } from "./tenant-context";
import { verifyAccessToken } from "./api-auth";
import { isUuid } from "./http";
import type { StoreRow } from "./auth";

export type ApiSession = {
  identity: { sub: string; name: string; stage: string; simulated: boolean };
  store: StoreRow;
  role: string;
  via: "bearer" | "cookie";
};

const STORE_SELECT = `s.id, s.slug, s.display_name, s.legal_entity_name, s.square_location_id, s.square_location_name,
            s.tax_rate_bps, s.square_tax_name, s.address, s.timezone, s.is_flagship`;

export async function requireApiSession(
  request: Request,
  options: { storeRequired?: boolean; roles?: string[]; mutation?: boolean; allowClosedStore?: boolean } = {},
): Promise<ApiSession | Response> {
  await ensureStoreReady();
  const bearer = request.headers.get("authorization");
  let sub = "";
  let name = "";
  let stage = "production";
  let simulated = false;
  let via: "bearer" | "cookie" = "cookie";

  if (bearer?.toLowerCase().startsWith("bearer ")) {
    const claims = await verifyAccessToken(bearer.slice(7).trim());
    if (claims === "expired") return apiFail(request, 401, "TOKEN_EXPIRED", "The access token has expired.");
    if (!claims) return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with a CypressBound store account.");
    sub = claims.sub;
    name = claims.sub;
    stage = claims.stage || "production";
    via = "bearer";
    if (!(await staffAccessAllowed(sub))) {
      return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with a CypressBound store account.");
    }
  } else {
    const identity = await resolveRequestIdentity(request);
    if (identity instanceof Response) return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with a CypressBound store account.");
    sub = identity.sub;
    name = identity.name || identity.sub;
    stage = identity.stage;
    simulated = identity.simulated;
  }

  if (simulated && (process.env.NODE_ENV === "production" || process.env.CURSOR_APP_ID || process.env.VERCEL)) {
    return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with a verified store account.");
  }
  if (options.mutation && via === "cookie" && !(await csrfOk(request))) {
    return apiFail(request, 403, "CSRF_FAILED", "This request did not come from the CypressBound app.");
  }
  if (options.mutation && via === "cookie" && request.headers.get("content-type")?.toLowerCase().startsWith("text/plain")) {
    return apiFail(request, 415, "UNSUPPORTED_MEDIA_TYPE", "Send application/json.");
  }
  if (options.mutation && via === "cookie" && !jsonContentType(request) && request.method !== "DELETE") {
    const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (type && type !== "multipart/form-data") {
      return apiFail(request, 415, "UNSUPPORTED_MEDIA_TYPE", "Send application/json.");
    }
  }
  if (options.mutation && stage === "preview") {
    return apiFail(request, 403, "PREVIEW_READ_ONLY", "Preview is read-only.");
  }

  return runWithTenant({ userSub: sub, storeId: null, role: null }, async () => {
    if (options.storeRequired === false) {
      return {
        identity: { sub, name, stage, simulated },
        store: { id: "", slug: "", display_name: "", legal_entity_name: "", square_location_id: null, square_location_name: "", tax_rate_bps: 0, square_tax_name: "", address: "", timezone: "", is_flagship: false },
        role: "",
        via,
      };
    }

    const storeId = request.headers.get("x-store-id")?.trim() || "";
    if (!isUuid(storeId)) return apiFail(request, 400, "STORE_ID_REQUIRED", "Send a valid X-Store-Id for this store.");

    const membership = await sqlOne<{ role: string }>(
      `select m.role
         from store_memberships m
         join stores s on s.id = m.store_id
        where m.user_sub = $1
          and m.store_id = $2
          and coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
          and ($3::boolean or s.closed_at is null)`,
      [sub, storeId, options.allowClosedStore === true],
    );
    if (!membership) return apiFail(request, 403, "STORE_MEMBERSHIP_REQUIRED", "That store is not available to this account.", storeId);

    const store = await sqlOne<StoreRow>(
      `select ${STORE_SELECT} from stores s where s.id = $1 and ($2::boolean or s.closed_at is null)`,
      [storeId, options.allowClosedStore === true],
    );
    if (!store) return apiFail(request, 404, "NOT_FOUND", "That store was not found.");

    if (options.roles && !options.roles.includes(membership.role)) {
      return apiFail(request, 403, "FORBIDDEN_ROLE", "This action needs an owner or manager.", store.id);
    }

    const bodyStore = new URL(request.url).searchParams.get("store_id");
    if (bodyStore && bodyStore !== store.id) {
      return apiFail(request, 409, "STORE_ID_MISMATCH", "The store in the request does not match X-Store-Id.", store.id);
    }

    return { identity: { sub, name, stage, simulated }, store, role: membership.role, via };
  });
}

export async function withApiSession(
  request: Request,
  options: { storeRequired?: boolean; roles?: string[]; mutation?: boolean; allowClosedStore?: boolean },
  handler: (session: ApiSession) => Promise<Response>,
): Promise<Response> {
  const session = await requireApiSession(request, options);
  if (session instanceof Response) return session;
  return runWithTenant(
    { userSub: session.identity.sub, storeId: session.store.id || null, role: session.role || null },
    () => handler(session),
  );
}

export async function assertBodyStore(request: Request, session: ApiSession, body: Record<string, unknown>): Promise<Response | null> {
  const bodyStore = typeof body.store_id === "string" ? body.store_id : "";
  if (bodyStore && bodyStore !== session.store.id) {
    return apiFail(request, 409, "STORE_ID_MISMATCH", "The store in the request does not match X-Store-Id.", session.store.id);
  }
  return null;
}

export async function membershipStores(userSub: string): Promise<StoreRow[]> {
  return sql<StoreRow>(
    `select ${STORE_SELECT}
     from stores s
     join store_memberships m on m.store_id = s.id
     where m.user_sub = $1
       and coalesce(m.access_status, 'ACTIVE') = 'ACTIVE'
       and s.closed_at is null
     order by s.is_flagship desc, s.display_name`,
    [userSub],
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
