// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession, type Session } from "./auth";
import { requireApiSession, type ApiSession } from "./api-session";
import { runWithTenant } from "./tenant-context";

export type StaffStoreSession = {
  storeId: string;
  storeSlug: string;
  role: string;
  userSub: string;
  displayName: string;
  address: string;
};

export async function requireStaffStore(request: Request, mutation = false): Promise<StaffStoreSession | Response> {
  if (request.headers.get("x-store-id")) {
    const session = await requireApiSession(request, { mutation });
    if (session instanceof Response) return session;
    return fromApi(session);
  }
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  if (mutation) {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
  }
  return fromCookie(session);
}

export async function withStaffStore(
  request: Request,
  mutation: boolean,
  handler: (session: StaffStoreSession) => Promise<Response>,
): Promise<Response> {
  const session = await requireStaffStore(request, mutation);
  if (session instanceof Response) return session;
  return runWithTenant(
    { userSub: session.userSub, storeId: session.storeId, role: session.role },
    () => handler(session),
  );
}

function fromApi(session: ApiSession): StaffStoreSession {
  return {
    storeId: session.store.id,
    storeSlug: session.store.slug,
    role: session.role,
    userSub: session.identity.sub,
    displayName: session.store.display_name,
    address: session.store.address,
  };
}

function fromCookie(session: Session): StaffStoreSession {
  return {
    storeId: session.store.id,
    storeSlug: session.store.slug,
    role: session.role,
    userSub: session.identity.sub,
    displayName: session.store.display_name,
    address: session.store.address,
  };
}
