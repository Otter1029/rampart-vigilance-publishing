// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, requireSession, withSession, type Session } from "./auth";

export async function requireStaff(request: Request): Promise<Session | Response> {
  return requireSession(request);
}

export async function withStaff(
  request: Request,
  handler: (session: Session) => Promise<Response>,
): Promise<Response> {
  return withSession(request, handler);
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

const INTENT_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function intentKey(value: string | null | undefined): string | null {
  const key = value?.trim() ?? "";
  return INTENT_KEY.test(key) ? key : null;
}

export function requireIntentKey(request: Request): string | Response {
  const key = intentKey(request.headers.get("idempotency-key"));
  if (!key) {
    return Response.json({ error: "Send a UUID Idempotency-Key for this submit." }, { status: 400 });
  }
  return key;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
