// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "./http";
import type { StaffStoreSession } from "./staff-store";

export function requireCounterStaff(session: StaffStoreSession): Response | null {
  if (session.role === "OWNER" || session.role === "CO_OWNER_MANAGER" || session.role === "CLERK") return null;
  return json({ error: "Counter staff access is required." }, 403);
}

export function requireOwnerManager(session: StaffStoreSession): Response | null {
  if (session.role === "OWNER" || session.role === "CO_OWNER_MANAGER") return null;
  return json({ error: "Only an owner or manager can change this setting." }, 403);
}

export function requireOwnerOrManager(session: StaffStoreSession): Response | null {
  return requireOwnerManager(session);
}

export function errorStatus(error: unknown, fallback = 500): number {
  if (error && typeof error === "object" && "status" in error && typeof (error as { status: unknown }).status === "number") {
    return (error as { status: number }).status;
  }
  return fallback;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
