// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { loadSquareConfig, maskSecret } from "@/lib/square";
import { requireManager } from "@/lib/staff";
import { encryptSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withSession(request, async (session) => {
    const square = await loadSquareConfig(session.store.id);
    const log = await sql(`select kind, status, detail, created_at from sync_log where store_id = $1 order by created_at desc limit 20`, [session.store.id]);
    const hooks = await sql(
      `select square_event_id, event_type, signature_valid, processed_at, process_error, received_at
       from square_webhook_events where store_id = $1 order by received_at desc limit 20`,
      [session.store.id],
    );
    return json({
      store: session.store,
      square: {
        connected: Boolean(square.accessToken && square.locationId),
        locationId: square.locationId,
        locationName: square.locationName,
        tokenHint: maskSecret(square.accessToken),
        webhookHint: maskSecret(square.webhookKey),
        googleHint: maskSecret(square.googleBooksKey),
        environment: square.environment,
        tokenFromEnv: Boolean(session.store.is_flagship && process.env.SQUARE_ACCESS_TOKEN?.trim()),
      },
      webhookPath: "/api/webhooks/square",
      log,
      hooks,
    });
  });
}

export async function PATCH(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const token = text(body.square_access_token);
    const webhook = text(body.square_webhook_signature_key);
    const google = text(body.google_books_api_key);
    if (token || webhook || google) {
      const manager = requireManager(session);
      if (manager) return manager;
    }
    if (text(body.display_name) || text(body.address) || text(body.square_location_name) || text(body.square_location_id) || body.tax_rate_bps !== undefined || text(body.square_tax_name)) {
      const manager = requireManager(session);
      if (manager) return manager;
      await sql(
        `update stores set
           display_name = coalesce(nullif($2,''), display_name),
           address = coalesce(nullif($3,''), address),
           square_location_name = coalesce(nullif($4,''), square_location_name),
           square_location_id = coalesce(nullif($5,''), square_location_id),
           tax_rate_bps = coalesce($6, tax_rate_bps),
           square_tax_name = coalesce(nullif($7,''), square_tax_name),
           updated_at = now()
         where id = $1`,
        [
          session.store.id,
          text(body.display_name),
          text(body.address),
          text(body.square_location_name),
          text(body.square_location_id),
          typeof body.tax_rate_bps === "number" ? body.tax_rate_bps : null,
          text(body.square_tax_name),
        ],
      );
    }
    if (token || webhook || google || text(body.square_environment)) {
      await sql(
        `update store_settings set
           square_access_token = case when $2 = '' then square_access_token else $2 end,
           square_webhook_signature_key = case when $3 = '' then square_webhook_signature_key else $3 end,
           google_books_api_key = case when $4 = '' then google_books_api_key else $4 end,
           square_environment = coalesce(nullif($5,''), square_environment),
           updated_at = now()
         where store_id = $1`,
        [session.store.id, token ? encryptSecret(token) : "", webhook ? encryptSecret(webhook) : "", google ? encryptSecret(google) : "", text(body.square_environment)],
      );
    }
    const square = await loadSquareConfig(session.store.id);
    const store = await sqlOne(`select * from stores where id = $1`, [session.store.id]);
    return json({ store, square: { connected: Boolean(square.accessToken && square.locationId), tokenHint: maskSecret(square.accessToken), locationId: square.locationId } });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
