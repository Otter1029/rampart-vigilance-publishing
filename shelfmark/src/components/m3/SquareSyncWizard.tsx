// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useState } from "react";

type Preview = {
  dry_run_id: string;
  dry_run_hash: string;
  environment: string;
  create_count: number;
  update_count: number;
  skip_count: number;
  warning_count: number;
  excluded_sample_count: number;
  location_mapped: boolean;
  rows: Array<{ catalog_item_id: string; title: string; action: string; track_inventory: boolean; warnings: string[] }>;
};

async function v1<T>(path: string, storeId: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-store-id": storeId,
      ...(init?.method && init.method !== "GET" ? { "idempotency-key": crypto.randomUUID() } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as { data?: T; error?: { message?: string } | string };
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
    throw new Error(message || `Request failed (${response.status})`);
  }
  return payload.data as T;
}

function squareEnvironmentLabel(value: string | undefined): "Sandbox" | "Production" {
  return (value || "").trim().toLowerCase() === "sandbox" ? "Sandbox" : "Production";
}

export function SquareSyncWizard({ storeId, environment, onError }: { storeId: string; environment?: string; onError: (value: string) => void }) {
  const [step, setStep] = useState(1);
  const squareEnvironment = squareEnvironmentLabel(environment);
  const squareEnvironmentCode = squareEnvironment === "Sandbox" ? "SANDBOX" : "PRODUCTION";
  const [connection, setConnection] = useState("");
  const [locationId, setLocationId] = useState("");
  const [bookTax, setBookTax] = useState("");
  const [drinkTax, setDrinkTax] = useState("");
  const [bookRate, setBookRate] = useState("");
  const [drinkRate, setDrinkRate] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [applyNote, setApplyNote] = useState("");
  const [queue, setQueue] = useState<Array<{ id: string; reason: string; priority: string; square_qty: number | null; cypressbound_qty: number | null }>>([]);

  async function loadQueue() {
    try {
      const data = await v1<{ rows: typeof queue }>(`/api/v1/square/reconciliation?status=OPEN`, storeId);
      setQueue(data.rows);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not load reconciliation.");
    }
  }

  return (
    <section className="card">
      <h2>Square live sync wizard</h2>
      <p className="muted">{squareEnvironment} is the Square environment saved in Store and Square settings. Nothing writes to Square until you approve a preview. Sample rows stay in the store.</p>
      <p><span className="pill pill-approved">{squareEnvironment}</span> Step {step} of 4</p>
      {step === 1 ? (
        <div>
          <p>Test the Square connection on the server. The access token is never shown back.</p>
          <button className="btn primary" type="button" onClick={() => {
            v1<{ status: string; checks: Array<{ detail: string }> }>(`/api/v1/square/connection/test`, storeId, { method: "POST", body: JSON.stringify({ environment: squareEnvironmentCode }) })
              .then((data) => { setConnection(data.checks?.[0]?.detail || data.status); setStep(2); })
              .catch((error: unknown) => {
                setConnection(error instanceof Error ? error.message : "Connection test failed.");
                setStep(2);
              });
          }}>Test connection</button>
          {connection ? <p>{connection}</p> : null}
          <button className="btn" type="button" onClick={() => setStep(2)}>Continue with CSV-ready preview</button>
        </div>
      ) : null}
      {step === 2 ? (
        <div className="fields">
          <label className="field span" id="square-location-map">Square location ID<input value={locationId} onChange={(event) => setLocationId(event.target.value)} placeholder="Paste the sandbox location ID" /></label>
          <label className="field">Book tax ID<input value={bookTax} onChange={(event) => setBookTax(event.target.value)} placeholder="From Square, no default rate" /></label>
          <label className="field">Book tax rate (bps)<input value={bookRate} onChange={(event) => setBookRate(event.target.value)} placeholder="Enter the mapped rate" /></label>
          <label className="field">Food and beverage tax ID<input value={drinkTax} onChange={(event) => setDrinkTax(event.target.value)} placeholder="From Square, no default rate" /></label>
          <label className="field">Food tax rate (bps)<input value={drinkRate} onChange={(event) => setDrinkRate(event.target.value)} placeholder="Enter the mapped rate" /></label>
          <button className="btn primary" type="button" onClick={() => {
            const jobs: Promise<unknown>[] = [];
            if (locationId.trim()) jobs.push(v1(`/api/v1/square/location-mapping`, storeId, { method: "PUT", body: JSON.stringify({ square_location_id: locationId.trim() }) }));
            const mappings = [];
            if (bookTax.trim()) mappings.push({ tax_category: "book_tax", square_tax_id: bookTax.trim(), rate_bps: bookRate ? Number(bookRate) : null });
            if (drinkTax.trim()) mappings.push({ tax_category: "food_beverage_tax", square_tax_id: drinkTax.trim(), rate_bps: drinkRate ? Number(drinkRate) : null });
            mappings.push({ tax_category: "exempt", square_tax_id: null });
            jobs.push(v1(`/api/v1/square/tax-mapping`, storeId, { method: "PUT", body: JSON.stringify({ mappings }) }));
            Promise.all(jobs).then(() => setStep(3)).catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not save mapping."));
          }}>Save location and tax map</button>
        </div>
      ) : null}
      {step === 3 ? (
        <div>
          <button className="btn primary" type="button" onClick={() => {
            v1<Preview>(`/api/v1/square/sync/dry-run`, storeId, { method: "POST", body: JSON.stringify({ environment: squareEnvironmentCode }) })
              .then(setPreview)
              .catch((error: unknown) => onError(error instanceof Error ? error.message : "Preview failed."));
          }}>Preview changes first</button>
          {preview ? (
            <div>
              <div className="stats">
                <div className="stat"><span className="muted">Create</span><b>{preview.create_count}</b></div>
                <div className="stat"><span className="muted">Update</span><b>{preview.update_count}</b></div>
                <div className="stat"><span className="muted">Skip</span><b>{preview.skip_count}</b></div>
                <div className="stat"><span className="muted">Samples excluded</span><b>{preview.excluded_sample_count}</b></div>
              </div>
              <p className="muted">Warnings: {preview.warning_count}. Location mapped: {preview.location_mapped ? "yes" : "not yet"}. Showing {Math.min(12, preview.rows.length)} of {preview.rows.length} rows.</p>
              {!preview.location_mapped ? <p><a href="#square-location-map">Map location & tax</a></p> : null}
              <div className="table-wrap">
              <table>
                <thead><tr><th>Title</th><th>Action</th><th>Track inventory</th><th>Warnings</th></tr></thead>
                <tbody>
                  {preview.rows.slice(0, 12).map((row) => (
                    <tr key={row.catalog_item_id}>
                      <td>{row.title}</td>
                      <td>{row.action === "CREATE" ? "Create" : row.action === "UPDATE" ? "Update" : "Skip"}</td>
                      <td>{row.track_inventory ? "Tracked" : "Not tracked"}</td>
                      <td>{row.warnings.map((warning) => warning === "TAX_UNMAPPED" ? "Tax not mapped" : warning).join(", ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <button className="btn" type="button" onClick={() => setStep(4)}>Review approval</button>
            </div>
          ) : <p className="muted">Run the preview to see creates, updates, excluded samples, and drink tracking.</p>}
        </div>
      ) : null}
      {step === 4 ? (
        <div>
          <p>Approving writes the previewed catalog to Square. Clerks cannot approve this step.</p>
          <button className="btn primary" type="button" disabled={!preview} onClick={() => {
            if (!preview) return;
            v1<{ status: string; detail: string }>(`/api/v1/square/sync/apply`, storeId, {
              method: "POST",
              body: JSON.stringify({ dry_run_id: preview.dry_run_id, dry_run_hash: preview.dry_run_hash, confirm: true }),
            }).then((data) => setApplyNote(data.detail || data.status)).catch((error: unknown) => onError(error instanceof Error ? error.message : "Apply failed."));
          }}>Approve batch upsert</button>
          {applyNote ? <p>{applyNote}</p> : null}
        </div>
      ) : null}
      <div className="toolbar">
        <button className="btn" type="button" disabled={step === 1} onClick={() => setStep(step - 1)}>Back</button>
        <button className="btn" type="button" onClick={() => void loadQueue()}>Refresh reconciliation</button>
      </div>
      <h3>Reconciliation queue</h3>
      {queue.length === 0 ? <p className="muted">No open Square count differences.</p> : queue.map((row) => (
        <p key={row.id}><span className="pill">{row.priority}</span> {row.reason} · CypressBound {row.cypressbound_qty ?? "—"} · Square {row.square_qty ?? "—"}</p>
      ))}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
