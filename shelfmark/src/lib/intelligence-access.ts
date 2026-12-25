// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "./auth";
import { json } from "./http";
import { takeRateLimit } from "./rate-limit";
import { requireStaffStore, withStaffStore, type StaffStoreSession } from "./staff-store";

export async function requireIntelligenceSession(request: Request, mutation = false): Promise<StaffStoreSession | Response> {
  return requireStaffStore(request, mutation);
}

export async function withIntelligenceSession(
  request: Request,
  mutation: boolean,
  handler: (session: StaffStoreSession) => Promise<Response>,
): Promise<Response> {
  return withStaffStore(request, mutation, handler);
}

export function requireIntelligenceManager(session: StaffStoreSession): Response | null {
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change pricing, reorders, or markdowns." }, 403);
  return null;
}

export function canWriteReorder(role: string): boolean {
  return role === "OWNER" || role === "CO_OWNER_MANAGER" || role === "STAFF";
}

export function requireReorderWriter(session: StaffStoreSession): Response | null {
  if (!canWriteReorder(session.role)) {
    return json({ error: "Only an owner, manager, or staff member can update reorder suggestions." }, 403);
  }
  return null;
}

export function allowIntelligenceRefresh(storeId: string): boolean {
  return takeRateLimit(`intelligence-refresh:${storeId}`, 8, Date.now(), 60_000);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
