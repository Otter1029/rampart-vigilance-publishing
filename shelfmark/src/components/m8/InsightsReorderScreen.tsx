// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/money";

type Tab = "pricing" | "reorders" | "markdowns";

type PricingRow = {
  id: string;
  title: string;
  sku: string;
  shelf_bin: string | null;
  current_price_cents: number;
  suggested_cents: number;
  rationale: string;
  flag: string;
};

type ReorderRow = {
  id: string;
  title: string;
  sku: string;
  shelf_bin: string | null;
  isbn_13: string | null;
  suggested_order_qty: number;
  on_hand_qty: number;
  rationale: string;
  reorder_score: number;
};

type MarkdownBatch = {
  id: string;
  aging_days: number;
  status: string;
  item_count: number;
  preview: {
    before_margin_cents?: number;
    after_margin_cents?: number;
    items?: Array<{ title: string; sku: string; before_cents: number; after_cents: number }>;
  };
  shelf_tags_html: string | null;
};

export function InsightsReorderScreen({
  storeQuery,
  role,
  onError,
}: {
  storeQuery: string;
  role: string;
  onError: (value: string) => void;
}) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const canWriteReorder = canManage || role === "STAFF";
  const [tab, setTab] = useState<Tab>("pricing");
  const [pricing, setPricing] = useState<PricingRow[]>([]);
  const [reorders, setReorders] = useState<ReorderRow[]>([]);
  const [markdowns, setMarkdowns] = useState<MarkdownBatch[]>([]);
  const [override, setOverride] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [pricingRes, reorderRes, markdownRes] = await Promise.all([
      csrfFetch(`/api/v1/staff/intelligence/pricing?${storeQuery}`),
      csrfFetch(`/api/v1/staff/intelligence/reorders?${storeQuery}`),
      csrfFetch(`/api/v1/staff/intelligence/markdowns?${storeQuery}`),
    ]);
    const pricingBody = await pricingRes.json() as { recommendations?: PricingRow[]; error?: string };
    const reorderBody = await reorderRes.json() as { suggestions?: ReorderRow[]; error?: string };
    const markdownBody = await markdownRes.json() as { batches?: MarkdownBatch[]; error?: string };
    if (!pricingRes.ok) throw new Error(pricingBody.error || "Could not load pricing advice.");
    if (!reorderRes.ok) throw new Error(reorderBody.error || "Could not load reorder suggestions.");
    if (!markdownRes.ok) throw new Error(markdownBody.error || "Could not load markdown batches.");
    setPricing(pricingBody.recommendations ?? []);
    setReorders(reorderBody.suggestions ?? []);
    setMarkdowns(markdownBody.batches ?? []);
  }, [storeQuery]);

  useEffect(() => {
    load().catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not load insights."));
  }, [load, onError]);

  async function refresh() {
    setBusy(true);
    try {
      const response = await csrfFetch(`/api/v1/staff/intelligence/refresh?${storeQuery}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error || "Could not refresh insights.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not refresh insights.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, status: "ACCEPTED" | "OVERRIDDEN" | "DISMISSED") {
    const cents = status === "OVERRIDDEN" ? Math.round(Number(override[id]) * 100) : undefined;
    const response = await csrfFetch(`/api/v1/staff/intelligence/pricing/${id}?${storeQuery}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, override_cents: cents }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) throw new Error(body.error || "Could not save that pricing decision.");
    await load();
  }

  return (
    <section className="insights-screen">
      <div className="insights-head">
        <div>
          <h1>Insights & Reorder</h1>
          <p className="muted">Shelf advice stays a suggestion until an owner or manager accepts it. Prices never change on their own.</p>
        </div>
        {canManage ? (
          <button className="btn primary" type="button" disabled={busy} onClick={() => { void refresh(); }}>
            {busy ? "Refreshing…" : "Refresh advice"}
          </button>
        ) : null}
      </div>
      <div className="insights-tabs" role="tablist" aria-label="Insights sections">
        {([
          ["pricing", "Pricing Advisor"],
          ["reorders", "Reorder PO Queue"],
          ["markdowns", "Dead-Stock Markdowns"],
        ] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "pricing" ? (
        <div className="insights-list">
          {pricing.length === 0 ? <p className="muted">No pricing suggestions are waiting. Refresh advice after the shelf changes.</p> : null}
          {pricing.map((row) => (
            <article key={row.id} className="card insight-card">
              <div className="insight-card-top">
                <strong>{row.title}</strong>
                <span className="pill">{row.sku}{row.shelf_bin ? ` · ${row.shelf_bin}` : ""}</span>
              </div>
              <p>Now {formatMoney(row.current_price_cents)} · Suggested {formatMoney(row.suggested_cents)}</p>
              <p className="why"><strong>Why?</strong> {row.rationale}</p>
              {canManage ? (
                <div className="toolbar">
                  <button className="btn primary" type="button" onClick={() => { void decide(row.id, "ACCEPTED").catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not accept.")); }}>Accept</button>
                  <input
                    aria-label={`Override price for ${row.title}`}
                    inputMode="decimal"
                    placeholder="Override $"
                    value={override[row.id] ?? ""}
                    onChange={(event) => setOverride({ ...override, [row.id]: event.target.value })}
                  />
                  <button className="btn" type="button" onClick={() => { void decide(row.id, "OVERRIDDEN").catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not override.")); }}>Override</button>
                  <button className="btn" type="button" onClick={() => { void decide(row.id, "DISMISSED").catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not dismiss.")); }}>Dismiss</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}

      {tab === "reorders" ? (
        <div className="insights-list">
          <div className="toolbar">
            <a className="btn" href={`/api/v1/staff/intelligence/reorders/export.csv?${storeQuery}`}>Download Ingram draft PO</a>
          </div>
          {reorders.length === 0 ? <p className="muted">No reorder suggestions are open.</p> : null}
          {reorders.map((row) => (
            <article key={row.id} className="card insight-card">
              <div className="insight-card-top">
                <strong>{row.title}</strong>
                <span className="pill">{row.sku}{row.shelf_bin ? ` · ${row.shelf_bin}` : ""}</span>
              </div>
              <p>Order {row.suggested_order_qty} · {row.on_hand_qty} on hand{row.isbn_13 ? ` · ${row.isbn_13}` : ""}</p>
              <p className="why"><strong>Why?</strong> {row.rationale}</p>
              {canWriteReorder ? <div className="toolbar">
                <button className="btn primary" type="button" onClick={() => {
                  csrfFetch(`/api/v1/staff/intelligence/reorders/${row.id}?${storeQuery}`, {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ status: "ORDERED" }),
                  }).then(async (response) => {
                    const body = await response.json() as { error?: string };
                    if (!response.ok) throw new Error(body.error || "Could not mark that reorder ordered.");
                    await load();
                  }).catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not mark that reorder ordered."));
                }}>Mark ordered</button>
                <button className="btn" type="button" onClick={() => {
                  csrfFetch(`/api/v1/staff/intelligence/reorders/${row.id}?${storeQuery}`, {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ status: "DISMISSED" }),
                  }).then(async (response) => {
                    const body = await response.json() as { error?: string };
                    if (!response.ok) throw new Error(body.error || "Could not dismiss that reorder.");
                    await load();
                  }).catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not dismiss that reorder."));
                }}>Dismiss</button>
              </div> : null}
            </article>
          ))}
        </div>
      ) : null}

      {tab === "markdowns" ? (
        <div className="insights-list">
          {markdowns.length === 0 ? <p className="muted">No dead-stock batches yet. Refresh advice to draft 90, 180, and 365 day markdowns.</p> : null}
          {markdowns.map((batch) => (
            <article key={batch.id} className="card insight-card">
              <div className="insight-card-top">
                <strong>{batch.aging_days}-day markdown</strong>
                <span className="pill">{batch.status}</span>
              </div>
              <p>{batch.item_count} {batch.item_count === 1 ? "title" : "titles"} · margin {formatMoney(batch.preview.before_margin_cents ?? 0)} → {formatMoney(batch.preview.after_margin_cents ?? 0)}</p>
              <p className="why"><strong>Why?</strong> These copies have not sold in {batch.aging_days} days. The draft keeps every price at or above the shop floor.</p>
              <ul className="insight-preview">
                {(batch.preview.items ?? []).slice(0, 6).map((item) => (
                  <li key={`${batch.id}-${item.sku}`}>{item.title} · {item.sku} · {formatMoney(item.before_cents)} → {formatMoney(item.after_cents)}</li>
                ))}
              </ul>
              <div className="toolbar">
                {batch.shelf_tags_html ? (
                  <button className="btn" type="button" onClick={() => {
                    const popup = window.open("", "_blank");
                    if (!popup) return;
                    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Clearance shelf tags</title>
                      <style>
                        body { font-family: Georgia, serif; color: #18221D; background: #F6F2E8; margin: 24px; }
                        h1 { color: #173B2D; }
                        .clearance-tag { border: 2px solid #173B2D; border-radius: 12px; padding: 12px; margin: 0 0 12px; break-inside: avoid; }
                        .eyebrow { color: #173B2D; letter-spacing: 0.04em; text-transform: uppercase; font-size: 12px; }
                        @media print { body { background: white; } .clearance-tag { page-break-inside: avoid; } }
                      </style></head><body>${batch.shelf_tags_html ?? ""}</body></html>`);
                    popup.document.close();
                    popup.focus();
                    popup.print();
                  }}>Print clearance tags</button>
                ) : null}
                {canManage && batch.status === "DRAFT" ? (
                  <button className="btn primary" type="button" onClick={() => {
                    csrfFetch(`/api/v1/staff/intelligence/markdowns/${batch.id}/apply?${storeQuery}`, {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({}),
                    })
                      .then(async (response) => {
                        const body = await response.json() as { error?: string };
                        if (!response.ok) throw new Error(body.error || "Could not apply markdowns.");
                        await load();
                      })
                      .catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not apply markdowns."));
                  }}>Apply markdowns</button>
                ) : null}
                {canManage && batch.status === "APPLIED" ? (
                  <button className="btn" type="button" onClick={() => {
                    csrfFetch(`/api/v1/staff/intelligence/markdowns/${batch.id}/revert?${storeQuery}`, {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({}),
                    })
                      .then(async (response) => {
                        const body = await response.json() as { error?: string };
                        if (!response.ok) throw new Error(body.error || "Could not restore prices.");
                        await load();
                      })
                      .catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not restore prices."));
                  }}>Restore prior prices</button>
                ) : null}
              </div>
              {batch.shelf_tags_html ? <div className="clearance-sheet" dangerouslySetInnerHTML={{ __html: batch.shelf_tags_html }} /> : null}
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
