// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { readJson, text } from "@/lib/http";
import { testSquareConnection, type SquareEnvironment } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
  if (started instanceof Response) return started;
  if (started.replay) return started.replay;
  const environment: SquareEnvironment = text(body.environment) === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
  const result = await testSquareConnection(session.store.id, environment);
  const { error_code: errorCode, locations, taxes, ...safe } = result;
  void locations;
  void taxes;
  const response = errorCode && result.status === "FAILED" && errorCode !== "SQUARE_TOKEN_INVALID"
    ? apiFail(request, errorCode === "SQUARE_RATE_LIMITED" ? 429 : 502, errorCode, result.checks[0]?.detail || "Square connection failed.", session.store.id)
    : apiOk(request, { ...safe, locations: result.locations, taxes: result.taxes }, 200, session.store.id);
  return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
