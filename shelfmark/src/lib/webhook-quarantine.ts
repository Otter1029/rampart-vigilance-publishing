// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";

export type QuarantineReason = "UNMAPPED_LOCATION" | "UNKNOWN_STORE" | "MALFORMED_ROUTING";

export type QuarantineRow = {
  id: string;
  square_event_id: string;
  event_type: string;
  square_location_id: string | null;
  reason: QuarantineReason;
  payload: unknown;
  status: "OPEN" | "MAPPED" | "DISMISSED";
  store_id: string | null;
  mapped_store_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  received_at: string;
};

const SCOPE_SQL = `(
  store_id = $1
  OR mapped_store_id = $1
  OR (
    store_id IS NULL
    AND mapped_store_id IS NULL
    AND EXISTS (SELECT 1 FROM stores s WHERE s.id = $1 AND s.is_flagship = true)
  )
)`;

export async function quarantineSquareWebhook(input: {
  eventId: string;
  eventType: string;
  locationId: string | null;
  reason: QuarantineReason;
  payload: unknown;
}): Promise<void> {
  await sql(
    `insert into square_webhook_quarantine (
      square_event_id, event_type, square_location_id, reason, payload, status, store_id
    ) values ($1,$2,$3,$4,$5::jsonb,'OPEN',null)
    on conflict (square_event_id) do nothing`,
    [input.eventId, input.eventType, input.locationId, input.reason, JSON.stringify(input.payload ?? {})],
  );
}

export async function listOpenQuarantine(storeId: string): Promise<QuarantineRow[]> {
  return sql<QuarantineRow>(
    `select id, square_event_id, event_type, square_location_id, reason, payload, status,
            store_id, mapped_store_id, reviewed_by, reviewed_at::text, review_note, received_at::text
       from square_webhook_quarantine
      where status = 'OPEN'
        and ${SCOPE_SQL}
      order by received_at desc
      limit 100`,
    [storeId],
  );
}

export async function countOpenQuarantine(storeId: string): Promise<number> {
  const row = await sqlOne<{ n: string }>(
    `select count(*)::text as n
       from square_webhook_quarantine
      where status = 'OPEN'
        and ${SCOPE_SQL}`,
    [storeId],
  );
  return Number(row?.n ?? 0);
}

export async function loadQuarantine(id: string, storeId: string): Promise<QuarantineRow | null> {
  return sqlOne<QuarantineRow>(
    `select id, square_event_id, event_type, square_location_id, reason, payload, status,
            store_id, mapped_store_id, reviewed_by, reviewed_at::text, review_note, received_at::text
       from square_webhook_quarantine
      where id = $1
        and (
          store_id = $2
          OR mapped_store_id = $2
          OR (
            store_id IS NULL
            AND mapped_store_id IS NULL
            AND EXISTS (SELECT 1 FROM stores s WHERE s.id = $2 AND s.is_flagship = true)
          )
        )`,
    [id, storeId],
  );
}

export function quarantineVisibleToStore(event: Pick<QuarantineRow, "store_id" | "mapped_store_id">, storeId: string, isFlagship: boolean): boolean {
  if (event.store_id === storeId || event.mapped_store_id === storeId) return true;
  return event.store_id == null && event.mapped_store_id == null && isFlagship;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
