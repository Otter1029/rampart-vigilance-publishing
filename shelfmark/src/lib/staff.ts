// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, requireSession, type Session } from "./auth";

export async function requireStaff(request: Request): Promise<Session | Response> {
  return requireSession(request);
}

export function requireWriter(session: Session): Response | null {
  return assertWritable(session);
}

export function requireManager(session: Session): Response | null {
  if (!canApprove(session.role)) {
    return Response.json({ error: "An owner or manager needs to approve that." }, { status: 403 });
  }
  return null;
}

export function idempotencyKey(request: Request, fallback: string): string {
  return request.headers.get("idempotency-key")?.trim() || fallback;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
