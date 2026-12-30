// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useCallback, useEffect, useState } from "react";
import { ReceiptModal, type ReceiptView } from "./ReceiptModal";

type Sale = {
  order_ref: string;
  created_at: string;
  total_cents: number;
  status: string;
  items: string;
  tenders: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function SalesHistory({ storeQuery, refreshKey, onError, onChanged }: { storeQuery: string; refreshKey: number; onError: (value: string) => void; onChanged: () => void }) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [refundRef, setRefundRef] = useState("");
  const [restock, setRestock] = useState(true);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    api<{ sales: Sale[] }>(`/api/v1/staff/sales?${storeQuery}`)
      .then((data) => setSales(data.sales ?? []))
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load sales."));
  }, [onError, storeQuery]);

  useEffect(() => { load(); }, [load, refreshKey]);

  async function viewReceipt(orderRef: string) {
    try {
      const data = await api<{ receipt: ReceiptView }>(`/api/v1/staff/sales?${storeQuery}&order_ref=${encodeURIComponent(orderRef)}`);
      setReceipt(data.receipt);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not open that receipt.");
    }
  }

  async function refund() {
    try {
      const data = await api<{ restocked: boolean }>(`/api/v1/staff/sales/refund?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ order_ref: refundRef, restock, idempotency_key: crypto.randomUUID() }),
      });
      setNotice(data.restocked ? "Refund recorded and returned items were put back on the shelf." : "Refund recorded.");
      setRefundRef("");
      load();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not refund that sale.");
    }
  }

  return (
    <section className="card sales-history">
      <h2>Sales & Receipts</h2>
      <p className="muted">Recent counter sales, Square sales, receipts, and customer returns. A line marked needs review was sold in Square before it was linked to an item here.</p>
      {notice ? <p className="banner">{notice}</p> : null}
      {sales.length === 0 ? <p className="muted">No sales recorded yet.</p> : null}
      {sales.map((sale) => (
        <article key={sale.order_ref} className="sale-row">
          <strong>{sale.order_ref}</strong>
          <div className="muted">{new Date(sale.created_at).toLocaleString()} · {sale.status.replaceAll("_", " ")}</div>
          <div>{sale.items}</div>
          <div>{money(sale.total_cents)} · {sale.tenders}</div>
          <div className="toolbar">
            <button className="btn" type="button" onClick={() => void viewReceipt(sale.order_ref)}>View receipt</button>
            {sale.status !== "REFUNDED" ? <button className="btn" type="button" onClick={() => setRefundRef(sale.order_ref)}>Refund / Return</button> : null}
          </div>
          {refundRef === sale.order_ref ? (
            <div className="banner">
              <p>Refund sale {sale.order_ref}?</p>
              <label><input type="checkbox" checked={restock} onChange={(event) => setRestock(event.target.checked)} /> Put returned items back on the shelf</label>
              <div className="toolbar">
                <button className="btn primary" type="button" onClick={() => void refund()}>Record refund</button>
                <button className="btn" type="button" onClick={() => setRefundRef("")}>Cancel</button>
              </div>
            </div>
          ) : null}
        </article>
      ))}
      {receipt ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} /> : null}
    </section>
  );
}
