// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertBodyStore, requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { readJson } from "@/lib/http";
import { applyScanBatch, type ScanBatchItem } from "@/lib/scan-batch";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireApiSession(request, { mutation: true });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const mismatch = await assertBodyStore(request, session, body);
  if (mismatch) return mismatch;
  const scans = Array.isArray(body.scans) ? (body.scans as ScanBatchItem[]) : null;
  if (!scans) return apiFail(request, 400, "VALIDATION_FAILED", "Send a scans array.", session.store.id);
  if (scans.length > 50) return apiFail(request, 400, "VALIDATION_FAILED", "Send at most 50 scans in one batch.", session.store.id);
  const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
  if (started instanceof Response) return started;
  if (started.replay) return started.replay;
  const results = await applyScanBatch(session.store.id, session.identity.sub, scans);
  const summary = {
    received: results.length,
    synced: results.filter((row) => row.status === "SYNCED").length,
    needs_review: results.filter((row) => row.status === "NEEDS_REVIEW").length,
    rejected: results.filter((row) => row.status === "REJECTED").length,
    replayed: results.filter((row) => row.status === "REPLAYED").length,
  };
  const status = summary.needs_review || summary.rejected ? 202 : 200;
  const response = apiOk(request, { batch_id: randomUUID(), summary, results }, status, session.store.id);
  return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
