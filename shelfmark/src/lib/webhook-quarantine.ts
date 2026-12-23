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
  mapped_store_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  received_at: string;
};

export async function quarantineSquareWebhook(input: {
  eventId: string;
  eventType: string;
  locationId: string | null;
  reason: QuarantineReason;
  payload: unknown;
}): Promise<void> {
  await sql(
    `insert into square_webhook_quarantine (
      square_event_id, event_type, square_location_id, reason, payload, status
    ) values ($1,$2,$3,$4,$5::jsonb,'OPEN')
    on conflict (square_event_id) do nothing`,
    [input.eventId, input.eventType, input.locationId, input.reason, JSON.stringify(input.payload ?? {})],
  );
}

export async function listOpenQuarantine(): Promise<QuarantineRow[]> {
  return sql<QuarantineRow>(
    `select id, square_event_id, event_type, square_location_id, reason, payload, status,
            mapped_store_id, reviewed_by, reviewed_at::text, review_note, received_at::text
       from square_webhook_quarantine
      where status = 'OPEN'
      order by received_at desc
      limit 100`,
  );
}

export async function loadQuarantine(id: string): Promise<QuarantineRow | null> {
  return sqlOne<QuarantineRow>(
    `select id, square_event_id, event_type, square_location_id, reason, payload, status,
            mapped_store_id, reviewed_by, reviewed_at::text, review_note, received_at::text
       from square_webhook_quarantine
      where id = $1`,
    [id],
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
