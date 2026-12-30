// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sql } from "@/lib/db";
import { intOrNull, readJson, text } from "@/lib/http";
import { activeSquareEnvironment } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

const CATEGORIES = new Set(["book_tax", "food_beverage_tax", "exempt"]);

export async function PUT(request: Request) {
    return withApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const body = await readJson(request);
    const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
    if (started instanceof Response) return started;
    if (started.replay) return started.replay;
    const mappings = Array.isArray(body.mappings) ? body.mappings : [];
    const environment = await activeSquareEnvironment(session.store.id);
    for (const raw of mappings) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const category = text(row.tax_category);
      if (!CATEGORIES.has(category)) {
        const failed = apiFail(request, 400, "VALIDATION_FAILED", "Tax category must be book tax, food and beverage tax, or exempt.", session.store.id);
        return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
      }
      const taxId = text(row.square_tax_id) || null;
      if (category !== "exempt" && !taxId) {
        const failed = apiFail(request, 400, "VALIDATION_FAILED", "Map a Square tax before saving this category.", session.store.id);
        return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
      }
      const rate = intOrNull(row.rate_bps);
      await sql(
        `insert into square_tax_mappings (store_id, environment, tax_category, square_tax_id, square_tax_name, rate_bps, mapped_by)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (store_id, environment, tax_category) do update
           set square_tax_id = excluded.square_tax_id, square_tax_name = excluded.square_tax_name, rate_bps = excluded.rate_bps, mapped_by = excluded.mapped_by, mapped_at = now()`,
        [session.store.id, environment, category, taxId, text(row.square_tax_name) || null, rate, session.identity.sub],
      );
    }
    const saved = await sql(`select tax_category, square_tax_id, square_tax_name, rate_bps from square_tax_mappings where store_id = $1 and environment = $2`, [session.store.id, environment]);
    await sql(`update stores set tax_config_json = $2::jsonb, updated_at = now() where id = $1`, [session.store.id, JSON.stringify({ environment, mappings: saved })]);
    const response = apiOk(request, { mappings: saved }, 200, session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
