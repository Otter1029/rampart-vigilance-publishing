// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { purchaseOrderStatusLabel } from "@/lib/order-labels";
import { useCallback, useEffect, useMemo, useState } from "react";

type Order = { id: string; po_number: string; status: string; vendor_name: string };
type Line = { purchase_order_id: string; isbn_13: string | null; description: string; qty_ordered: number; qty_received: number };
type Received = { isbn_13: string; qty: number; title: string };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function WholesaleReceivingPanel({
  storeQuery,
  role,
  onError,
  onReceived,
}: {
  storeQuery: string;
  role: string;
  onError: (value: string) => void;
  onReceived: (banner: string) => void;
}) {
  const manager = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [orders, setOrders] = useState<Order[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [poId, setPoId] = useState("");
  const [carton, setCarton] = useState("");
  const [packing, setPacking] = useState("");
  const [scan, setScan] = useState("");
  const [received, setReceived] = useState<Received[]>([]);
  const [banner, setBanner] = useState("");
  const [lastSummary, setLastSummary] = useState<Array<{ isbn_13: string; title: string; expected_qty: number; received_qty: number; shortage: number; overage: number }>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await api<{ orders: Order[]; lines: Line[] }>(`/api/receiving/shipments?${storeQuery}`);
    setOrders(data.orders ?? []);
    setLines(data.lines ?? []);
    setLoading(false);
  }, [storeQuery]);

  useEffect(() => {
    load().catch((err: unknown) => {
      setLoading(false);
      onError(err instanceof Error ? err.message : "Could not load purchase orders.");
    });
  }, [load, onError]);

  const expected = useMemo(() => {
    if (!poId) return [];
    return lines
      .filter((line) => line.purchase_order_id === poId && line.isbn_13)
      .map((line) => ({
        isbn_13: line.isbn_13 as string,
        title: line.description,
        expected_qty: Math.max(0, line.qty_ordered - line.qty_received),
      }));
  }, [lines, poId]);

  const comparison = useMemo(() => {
    const packed: Received[] = [];
    for (const raw of packing.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || /^isbn/i.test(line)) continue;
      const parts = line.split(/[,\t]/).map((part) => part.trim());
      const isbn = (parts[0] || "").replace(/[^0-9Xx]/g, "");
      if (isbn.length < 10) continue;
      packed.push({ isbn_13: isbn, qty: Math.max(1, Math.round(Number(parts[1] || "1") || 1)), title: parts[2] || isbn });
    }
    const map = new Map<string, { isbn_13: string; title: string; expected_qty: number; received_qty: number }>();
    for (const row of expected) map.set(row.isbn_13, { ...row, received_qty: 0 });
    for (const row of [...received, ...packed]) {
      const current = map.get(row.isbn_13) ?? { isbn_13: row.isbn_13, title: row.title, expected_qty: 0, received_qty: 0 };
      current.received_qty += row.qty;
      map.set(row.isbn_13, current);
    }
    return [...map.values()];
  }, [expected, received, packing]);

  function addScan() {
    const isbn = scan.replace(/[^0-9Xx]/g, "");
    if (isbn.length < 10) return;
    setReceived((current) => {
      const found = current.find((row) => row.isbn_13 === isbn);
      if (found) return current.map((row) => row.isbn_13 === isbn ? { ...row, qty: row.qty + 1 } : row);
      return [...current, { isbn_13: isbn, qty: 1, title: isbn }];
    });
    setScan("");
  }

  async function downloadOrder() {
    if (!poId) return;
    try {
      const response = await csrfFetch(`/api/wholesale/ingram-order?${storeQuery}&po=${encodeURIComponent(poId)}`, { cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "Could not download the order file.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "ingram-order.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not download the order file.");
    }
  }

  async function markOrdered() {
    if (!poId) return;
    try {
      await api(`/api/wholesale/orders/${poId}/ordered?${storeQuery}`, { method: "POST", body: JSON.stringify({}) });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not mark that order.");
    }
  }

  async function receiveBox() {
    try {
      const data = await api<{ banner?: string; summary?: { lines: Array<{ isbn_13: string; title: string; expected_qty: number; received_qty: number; shortage: number; overage: number }> } }>(`/api/receiving/shipments?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          po_id: poId || null,
          carton_number: carton,
          packing_list: packing,
          lines: received,
        }),
      });
      setBanner(data.banner || "Box received into inventory.");
      setLastSummary(data.summary?.lines ?? []);
      onReceived(data.banner || "");
      setReceived([]);
      setPacking("");
      setCarton("");
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not receive that box.");
    }
  }

  return (
    <section className="card wholesale-panel">
      <h2>Wholesale orders and receiving</h2>
      <p className="muted">Download a wholesale order file, then receive the box and compare what arrived with what you expected.</p>
      {banner ? <div className="banner match" role="status">{banner}</div> : null}
      {loading ? <p className="muted" role="status">Loading wholesale orders…</p> : null}
      <label className="field">Open purchase order
        <select value={poId} onChange={(event) => { setPoId(event.target.value); setLastSummary([]); setBanner(""); }}>
          <option value="">Walk-in box, no purchase order</option>
          {orders.map((order) => (
            <option key={order.id} value={order.id}>{order.po_number} · {order.vendor_name} · {purchaseOrderStatusLabel(order.status)}</option>
          ))}
        </select>
      </label>
      {poId ? <p className="po-detail-status">{orders.find((order) => order.id === poId)?.po_number} · {purchaseOrderStatusLabel(orders.find((order) => order.id === poId)?.status || "")}</p> : null}
      {manager && poId ? (
        <div className="toolbar">
          <button className="btn" type="button" onClick={() => { void downloadOrder(); }}>Download Ingram order file</button>
          <button className="btn" type="button" onClick={() => { void markOrdered(); }}>Mark ordered</button>
        </div>
      ) : null}
      <h3>Receive a box</h3>
      <label className="field">Box or carton label
        <input value={carton} onChange={(event) => setCarton(event.target.value)} placeholder="Optional carton label" />
      </label>
      <label className="field">Packing list
        <textarea value={packing} onChange={(event) => setPacking(event.target.value)} rows={3} placeholder="Paste one book per line: ISBN, quantity" />
      </label>
      <div className="toolbar">
        <input value={scan} onChange={(event) => setScan(event.target.value)} placeholder="Scan or type a book ISBN" />
        <button className="btn" type="button" onClick={addScan}>Add book</button>
      </div>
      <table className="receiving-compare">
        <thead><tr><th>Book</th><th>Expected</th><th>Received</th><th>Difference</th></tr></thead>
        <tbody>
          {(lastSummary.length ? lastSummary : comparison).map((row) => {
            const shortage = "shortage" in row ? row.shortage : Math.max(0, row.expected_qty - row.received_qty);
            const overage = "overage" in row ? row.overage : Math.max(0, row.received_qty - row.expected_qty);
            return (
              <tr key={row.isbn_13} className={shortage ? "short" : overage ? "over" : ""}>
                <td>{row.title}<div className="muted">{row.isbn_13}</div></td>
                <td>{row.expected_qty}</td>
                <td>{row.received_qty}</td>
                <td>{shortage ? `Short ${shortage}` : overage ? `${overage} extra` : "Matched"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {comparison.length === 0 && lastSummary.length === 0 ? <p className="muted">Choose a purchase order or add the books in this box.</p> : null}
      <button className="btn copper" type="button" onClick={() => { void receiveBox(); }}>Receive into inventory</button>
    </section>
  );
}
