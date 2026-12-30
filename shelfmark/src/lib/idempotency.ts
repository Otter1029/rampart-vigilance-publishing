// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { apiFail, payloadHash } from "./api-v1";
import { isUuid } from "./http";

export async function beginIdempotency(
  request: Request,
  storeId: string,
  actorId: string,
  body: unknown,
): Promise<{ key: string; replay?: Response } | Response> {
  const key = request.headers.get("idempotency-key")?.trim() || "";
  if (!isUuid(key)) {
    return apiFail(request, 400, "IDEMPOTENCY_KEY_REQUIRED", "Send a UUID Idempotency-Key for this change.", storeId);
  }
  const method = request.method.toUpperCase();
  const path = new URL(request.url).pathname;
  const hash = payloadHash(body);
  const existing = await sqlOne<{
    request_hash: string;
    state: string;
    response_status: number | null;
    response_body: unknown;
  }>(
    `select request_hash, state, response_status, response_body
     from api_idempotency_keys
     where store_id = $1 and actor_id = $2 and method = $3 and path = $4 and idempotency_key = $5
       and expires_at > now()`,
    [storeId, actorId, method, path, key],
  );
  if (existing) {
    if (existing.request_hash !== hash) {
      return apiFail(request, 409, "IDEMPOTENCY_CONFLICT", "That Idempotency-Key was already used with a different request.", storeId);
    }
    if (existing.state === "IN_PROGRESS") {
      return apiFail(request, 409, "REQUEST_IN_PROGRESS", "That request is still running. Retry in a moment.", storeId);
    }
    return {
      key,
      replay: Response.json(existing.response_body, {
        status: existing.response_status ?? 200,
        headers: { "idempotent-replayed": "true", "cache-control": "private, no-store" },
      }),
    };
  }
  await sql(
    `insert into api_idempotency_keys (store_id, actor_id, method, path, idempotency_key, request_hash, state)
     values ($1,$2,$3,$4,$5,$6,'IN_PROGRESS')`,
    [storeId, actorId, method, path, key, hash],
  );
  return { key };
}

export async function finishIdempotency(
  storeId: string,
  actorId: string,
  request: Request,
  key: string,
  response: Response,
): Promise<Response> {
  if (response.status >= 500) {
    await sql(
      `delete from api_idempotency_keys
       where store_id = $1 and actor_id = $2 and method = $3 and path = $4 and idempotency_key = $5`,
      [storeId, actorId, request.method.toUpperCase(), new URL(request.url).pathname, key],
    );
    return response;
  }
  const body = await response.clone().json().catch(() => null);
  await sql(
    `update api_idempotency_keys
     set state = 'COMPLETED', response_status = $6, response_body = $7::jsonb
     where store_id = $1 and actor_id = $2 and method = $3 and path = $4 and idempotency_key = $5`,
    [storeId, actorId, request.method.toUpperCase(), new URL(request.url).pathname, key, response.status, JSON.stringify(body)],
  );
  return response;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
