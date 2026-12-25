// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sqlOne } from "@/lib/db";
import { readJson } from "@/lib/http";
import { activeSquareEnvironment, buildDryRun, loadCatalogForSync, taxMapStatus } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const body = await readJson(request);
    const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
    if (started instanceof Response) return started;
    if (started.replay) return started.replay;
    const environment = await activeSquareEnvironment(session.store.id);
    const store = await sqlOne<{ square_location_id: string | null }>(`select square_location_id from stores where id = $1`, [session.store.id]);
    const items = await loadCatalogForSync(session.store.id);
    const taxes = await taxMapStatus(session.store.id, environment);
    const preview = buildDryRun({
      storeId: session.store.id,
      environment,
      locationId: store?.square_location_id ?? null,
      items,
      taxMapped: taxes,
    });
    const saved = await sqlOne<{ id: string }>(
      `insert into square_dry_runs (store_id, environment, dry_run_hash, preview_json, created_by)
       values ($1,$2,$3,$4::jsonb,$5) returning id`,
      [session.store.id, environment, preview.dry_run_hash, JSON.stringify(preview), session.identity.sub],
    );
    const response = apiOk(request, {
      dry_run_id: saved?.id,
      ...preview,
      location_mapped: Boolean(store?.square_location_id),
      tax_mapped: taxes,
    }, 200, session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
