// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type Health = {
  square: {
    environment: string;
    token_present: boolean;
    webhook_key_present: boolean;
    location_id: string | null;
    location_mapped: boolean;
    tax_name: string;
    tax_rate_bps: number;
    tax_mapped: boolean;
    webhook_url: string;
    health: string;
  };
  google_books: { key_present: boolean; status: string; note: string };
  quarantine_open: number;
};

type QuarantineEvent = {
  id: string;
  square_event_id: string;
  event_type: string;
  square_location_id: string | null;
  reason: string;
  received_at: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function IntegrationsCutoverCard({
  storeQuery,
  role,
  onError,
}: {
  storeQuery: string;
  role: string;
  onError: (value: string) => void;
}) {
  const [health, setHealth] = useState<Health | null>(null);
  const [events, setEvents] = useState<QuarantineEvent[]>([]);
  const canReview = role === "OWNER" || role === "CO_OWNER_MANAGER";

  const reload = () => {
    if (!canReview) return;
    api<Health>(`/api/v1/staff/integrations?${storeQuery}`)
      .then(setHealth)
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load integration health."));
    api<{ events: QuarantineEvent[] }>(`/api/v1/staff/webhooks/quarantine?${storeQuery}`)
      .then((data) => setEvents(data.events ?? []))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load webhook quarantine."));
  };

  useEffect(() => { reload(); }, [storeQuery, canReview]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!canReview) {
    return (
      <section className="card">
        <h2>Store Integrations & Live Cutover</h2>
        <p className="muted">Owners and managers can review Square readiness and quarantined webhooks.</p>
      </section>
    );
  }

  return (
    <section className="card cutover-card">
      <h2>Store Integrations & Live Cutover</h2>
      <p className="muted">Readiness for Square and Google Books. Secrets stay on the server and never appear here.</p>
      {health ? (
        <div className="cutover-grid">
          <p><span className={`pill ${health.square.environment === "PRODUCTION" ? "ready" : "amber"}`}>{health.square.environment === "PRODUCTION" ? "Production" : "Sandbox"}</span> {health.square.health === "CSV_FIRST" ? "Square sync: CSV export ready" : `Square sync: ${health.square.health === "READY" ? "ready" : "needs mapping"}`}</p>
          <p>Location ID: {health.square.location_mapped ? health.square.location_id : "Not mapped"}</p>
          <p>Tax: {health.square.tax_name} · {(health.square.tax_rate_bps / 100).toFixed(2)}% · {health.square.tax_mapped ? "mapped" : "needs mapping"}</p>
          <p>Access token: {health.square.token_present ? "stored" : "not set"} · Webhook key: {health.square.webhook_key_present ? "stored" : "not set"}</p>
          <details>
            <summary>Advanced setup</summary>
            <p>Automatic Square updates: <code>{health.square.webhook_url}</code></p>
          </details>
          <p>Google Books: {health.google_books.status.replaceAll("_", " ")}. {health.google_books.note}</p>
        </div>
      ) : <p className="muted">Loading cutover health…</p>}
      <h3>Unmapped Square webhook quarantine</h3>
      <p className="muted">Unknown locations and malformed routing stay here until a manager maps them to this store or dismisses them. {health ? `${health.quarantine_open} open.` : ""}</p>
      {events.length === 0 ? <p className="muted">No quarantined webhook events.</p> : null}
      {events.map((event) => (
        <div key={event.id} className="quarantine-row">
          <div>
            <strong>{event.event_type}</strong>
            <div className="muted">{event.reason.replaceAll("_", " ")} · {event.square_location_id || "no location"} · {event.square_event_id}</div>
          </div>
          <div className="toolbar">
            <button className="btn primary" type="button" onClick={() => {
              api(`/api/v1/staff/webhooks/quarantine?${storeQuery}`, { method: "POST", body: JSON.stringify({ id: event.id, action: "map" }) })
                .then(() => reload())
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not map that event."));
            }}>Map to this store</button>
            <button className="btn" type="button" onClick={() => {
              api(`/api/v1/staff/webhooks/quarantine?${storeQuery}`, { method: "POST", body: JSON.stringify({ id: event.id, action: "dismiss" }) })
                .then(() => reload())
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not dismiss that event."));
            }}>Dismiss</button>
          </div>
        </div>
      ))}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
