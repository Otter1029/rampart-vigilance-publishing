// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useCallback, useEffect, useRef, useState } from "react";

type Order = {
  id: string;
  order_label: string;
  customer_name: string;
  customer_contact: string;
  title: string;
  author: string | null;
  isbn_13: string | null;
  qty: number;
  kind_label: string;
  status: string;
  arrival_notified_at: string | null;
  notes: string | null;
};

const FILTERS = [
  ["ALL", "All"],
  ["REQUESTED", "Requested"],
  ["ORDERED", "Ordered"],
  ["ARRIVED", "Arrived"],
  ["READY_FOR_PICKUP", "Ready for pickup"],
  ["PICKED_UP", "Picked up"],
  ["CANCELLED", "Cancelled"],
] as const;

const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  ORDERED: "Ordered",
  ARRIVED: "Arrived",
  READY_FOR_PICKUP: "Ready for pickup",
  PICKED_UP: "Picked up",
  CANCELLED: "Cancelled",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function SpecialOrdersPanel({
  storeQuery,
  refreshKey,
  onError,
}: {
  storeQuery: string;
  refreshKey: number;
  onError: (value: string) => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("ALL");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    customer_name: "",
    customer_contact: "",
    isbn_13: "",
    title: "",
    author: "",
    qty: "1",
    order_kind: "SPECIAL_ORDER",
    release_date: "",
    deposit: "",
    notes: "",
  });
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadSeq.current;
    const params = new URLSearchParams(storeQuery);
    if (filter !== "ALL") params.set("status", filter);
    const data = await api<{ orders: Order[] }>(`/api/special-orders?${params.toString()}`);
    let rows = data.orders ?? [];
    if (filter !== "ALL" && rows.length === 0) {
      const all = await api<{ orders: Order[] }>(`/api/special-orders?${storeQuery}`);
      rows = all.orders ?? [];
    }
    if (requestId !== loadSeq.current) return;
    setOrders(rows.filter((row) => filter === "ALL" || String(row.status).toUpperCase() === filter));
  }, [filter, storeQuery]);

  useEffect(() => {
    load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load special orders."));
  }, [load, onError, refreshKey]);

  async function save() {
    try {
      const data = await api<{ order: Order }>(`/api/special-orders?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          qty: Number(form.qty) || 1,
          deposit_cents: form.deposit ? Math.round(Number(form.deposit) * 100) : 0,
        }),
      });
      setNotice(`Saved ${data.order.order_label}.`);
      setForm({ customer_name: "", customer_contact: "", isbn_13: "", title: "", author: "", qty: "1", order_kind: "SPECIAL_ORDER", release_date: "", deposit: "", notes: "" });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save that special order.");
    }
  }

  async function act(id: string, action: string) {
    try {
      const data = await api<{ order: Order; notice?: string }>(`/api/special-orders/${id}?${storeQuery}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      setNotice(data.notice || `${data.order.order_label} is now ${STATUS_LABEL[data.order.status] || data.order.status}.`);
      setOrders((current) => current
        .map((row) => row.id === id ? { ...row, ...data.order } : row)
        .filter((row) => filter === "ALL" || String(row.status).toUpperCase() === filter));
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update that order.");
    }
  }

  return (
    <section className="card special-orders-panel">
      <h2>Special orders & pre-orders</h2>
      <p className="muted">Take a customer request, add it to a wholesale order, and mark it ready when the book arrives.</p>
      {notice ? <div className="banner match" role="status">{notice}</div> : null}
      <div className="fields">
        <label className="field">Customer name<input value={form.customer_name} onChange={(event) => setForm({ ...form, customer_name: event.target.value })} /></label>
        <label className="field">Email or phone<input value={form.customer_contact} onChange={(event) => setForm({ ...form, customer_contact: event.target.value })} /></label>
        <label className="field">Book ISBN or title<input value={form.title} onChange={(event) => {
          const value = event.target.value;
          const digits = value.replace(/[^0-9Xx]/g, "");
          setForm({ ...form, title: value, isbn_13: digits.length >= 10 ? value : "" });
        }} /></label>
        <label className="field">Author<input value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })} /></label>
        <label className="field">Quantity<input value={form.qty} onChange={(event) => setForm({ ...form, qty: event.target.value })} /></label>
        <label className="field">Type
          <select value={form.order_kind} onChange={(event) => setForm({ ...form, order_kind: event.target.value })}>
            <option value="SPECIAL_ORDER">Special order</option>
            <option value="PRE_ORDER">Pre-order</option>
          </select>
        </label>
        {form.order_kind === "PRE_ORDER" ? (
          <label className="field">Release date<input type="date" value={form.release_date} onChange={(event) => setForm({ ...form, release_date: event.target.value })} /></label>
        ) : null}
        <label className="field">Deposit paid<input value={form.deposit} onChange={(event) => setForm({ ...form, deposit: event.target.value })} placeholder="Optional dollars" /></label>
        <label className="field span">Notes<input value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
      </div>
      <button className="btn copper" type="button" onClick={() => { void save(); }}>Save special order</button>
      <div className="special-filters" role="group" aria-label="Special order filters">
        {FILTERS.map(([value, label]) => (
          <button key={value} className={filter === value ? "pill active" : "pill"} type="button" onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>
      <ul className="special-order-list">
        {orders.map((order) => (
          <li key={order.id}>
            <div>
              <strong>{order.order_label}</strong> · {order.customer_name}
              <div>{order.title}{order.author ? ` · ${order.author}` : ""} · qty {order.qty}</div>
              <div className="muted">{order.kind_label} · {STATUS_LABEL[order.status] || order.status} · {order.customer_contact}</div>
            </div>
            <div className="special-actions">
              <button className="btn" type="button" onClick={() => { void act(order.id, "add_to_wholesale"); }}>Add to wholesale order</button>
              <button className="btn" type="button" onClick={() => { void act(order.id, "mark_arrived"); }}>Mark arrived</button>
              <button className="btn" type="button" onClick={() => { void act(order.id, "notify"); }}>Notify customer (Ready for pickup)</button>
              <button className="btn" type="button" onClick={() => { void act(order.id, "picked_up"); }}>Mark picked up</button>
              <button className="btn" type="button" onClick={() => { void act(order.id, "cancel"); }}>Cancel</button>
            </div>
          </li>
        ))}
      </ul>
      {orders.length === 0 ? <p className="muted">No special orders match this filter.</p> : null}
    </section>
  );
}
