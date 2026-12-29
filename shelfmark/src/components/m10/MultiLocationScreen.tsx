// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";

type OrgPayload = {
  organization: { id: string; org_name: string; slug: string; shared_loyalty_enabled: boolean } | null;
  stores: Array<{ store_id: string; branch_label: string | null; is_primary: boolean; display_name: string; slug: string }>;
  can_manage?: boolean;
};

type TransferPayload = {
  transfers: Array<{
    id: string;
    from_store_id: string;
    to_store_id: string;
    status: string;
    transfer_ref: string | null;
    notes: string | null;
  }>;
  items: Array<{
    id: string;
    transfer_id: string;
    title: string;
    qty: number;
    received_qty: number;
    isbn: string | null;
    sku?: string | null;
  }>;
};

type RollupPayload = {
  stores: Array<{ store_id: string; display_name: string; branch_label: string | null }>;
  transfers: { draft: number; in_transit: number; received: number; canceled: number; open: number };
};

type CatalogHit = {
  id: string;
  title: string;
  sku: string;
  qty_on_hand: number;
  retail_price_cents: number | null;
  condition_grade: string | null;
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

export function MultiLocationScreen({
  storeQuery,
  currentStoreId,
  ownedStores,
  role,
  onError,
}: {
  storeQuery: string;
  currentStoreId: string;
  ownedStores: Array<{ id: string; display_name: string }>;
  role: string;
  onError: (value: string) => void;
}) {
  const canManage = role === "OWNER" || role === "CO_OWNER_MANAGER";
  const [org, setOrg] = useState<OrgPayload | null>(null);
  const [transfers, setTransfers] = useState<TransferPayload | null>(null);
  const [rollup, setRollup] = useState<RollupPayload | null>(null);
  const [toStoreId, setToStoreId] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [selected, setSelected] = useState<CatalogHit | null>(null);
  const [qty, setQty] = useState("1");
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});

  const load = () => {
    Promise.all([
      api<OrgPayload>(`/api/v1/staff/organizations?${storeQuery}`),
      api<TransferPayload>(`/api/v1/staff/organizations/transfers?${storeQuery}`),
      api<RollupPayload>(`/api/v1/staff/organizations/rollup?${storeQuery}`),
    ])
      .then(([nextOrg, nextTransfers, nextRollup]) => {
        setOrg(nextOrg);
        setTransfers(nextTransfers);
        setRollup(nextRollup);
        const other = nextOrg.stores.find((store) => store.store_id !== currentStoreId);
        if (other) setToStoreId(other.store_id);
      })
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load multi-location."));
  };

  useEffect(() => {
    load();
    // The parent passes a stable error setter for this settings tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeQuery, currentStoreId]);

  const storeName = (id: string) => org?.stores.find((store) => store.store_id === id)?.display_name || id;

  async function searchCatalog() {
    try {
      const data = await api<{ items: CatalogHit[] }>(`/api/catalog?${storeQuery}&q=${encodeURIComponent(query)}`);
      setHits((data.items ?? []).filter((item) => item.qty_on_hand > 0).slice(0, 12));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not search this store catalog.");
    }
  }

  return (
    <div className="billing-screen">
      <section className="card">
        <p className="eyebrow">Multi-location</p>
        <h1>Multi-Location & Transfers</h1>
        <p className="muted">Store groups share a rollup. Transfers stay inside one organization and never cross into another shop group.</p>
        {org?.organization ? (
          <div className="stats">
            <div className="stat"><span>Group</span><b>{org.organization.org_name}</b></div>
            <div className="stat"><span>Branches</span><b>{org.stores.length}</b></div>
            <div className="stat"><span>Open transfers</span><b>{rollup?.transfers.open ?? 0}</b></div>
            <div className="stat"><span>Received</span><b>{rollup?.transfers.received ?? 0}</b></div>
          </div>
        ) : canManage ? (
          <button className="btn primary" type="button" onClick={() => {
            api(`/api/v1/staff/organizations?${storeQuery}`, { method: "POST", body: JSON.stringify({}) })
              .then(load)
              .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not create the store group."));
          }}>Create store group</button>
        ) : (
          <p className="muted">Only an owner or manager can create a store group.</p>
        )}
      </section>

      {org?.organization ? (
        <section className="card">
          <h2>Branches</h2>
          <ul className="launch-checklist">
            {org.stores.map((store) => (
              <li key={store.store_id}>{store.display_name}{store.is_primary ? " · primary" : ""}{store.branch_label ? ` · ${store.branch_label}` : ""}</li>
            ))}
          </ul>
          {canManage ? ownedStores.filter((store) => !org.stores.some((branch) => branch.store_id === store.id)).map((store) => (
            <button key={store.id} className="btn" type="button" onClick={() => {
              api(`/api/v1/staff/organizations?${storeQuery}`, { method: "POST", body: JSON.stringify({ store_id: store.id }) })
                .then(load)
                .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not link that branch."));
            }}>Add {store.display_name} to this group</button>
          )) : null}
        </section>
      ) : null}

      {org?.organization ? (
        <section className="card">
          <h2>Inter-store transfers</h2>
          {org.stores.length < 2 ? (
            <p className="muted">Add a second branch to this group before shipping stock between stores.</p>
          ) : canManage ? (
            <div className="fields">
              <label className="field">Send to
                <select value={toStoreId} onChange={(event) => setToStoreId(event.target.value)}>
                  {org.stores.filter((store) => store.store_id !== currentStoreId).map((store) => (
                    <option key={store.store_id} value={store.store_id}>{store.display_name}</option>
                  ))}
                </select>
              </label>
              <label className="field span">Find item in this store
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title, SKU, or ISBN" />
              </label>
              <button className="btn" type="button" onClick={() => void searchCatalog()}>Search catalog</button>
              {hits.map((item) => (
                <button key={item.id} className={selected?.id === item.id ? "btn primary" : "btn"} type="button" onClick={() => setSelected(item)}>
                  {item.title} · {item.sku} · {item.qty_on_hand} on hand{item.condition_grade ? ` · ${item.condition_grade}` : ""}
                </button>
              ))}
              {selected ? <p className="muted">Selected {selected.title} · {selected.qty_on_hand} available</p> : <p className="muted">Pick a catalog item from this store. Free-text titles are not accepted.</p>}
              <label className="field">Qty<input value={qty} onChange={(event) => setQty(event.target.value)} /></label>
              <button className="btn primary" type="button" onClick={() => {
                if (!selected) {
                  onError("Pick a catalog item from the sending store.");
                  return;
                }
                api(`/api/v1/staff/organizations/transfers?${storeQuery}`, {
                  method: "POST",
                  body: JSON.stringify({
                    from_store_id: currentStoreId,
                    to_store_id: toStoreId,
                    items: [{ catalog_item_id: selected.id, qty: Number(qty) }],
                  }),
                }).then(() => {
                  setSelected(null);
                  setHits([]);
                  load();
                }).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not create the transfer."));
              }}>Create draft transfer</button>
            </div>
          ) : (
            <p className="muted">Only an owner or manager can create, ship, receive, or cancel transfers.</p>
          )}
          <ul className="launch-checklist">
            {(transfers?.transfers ?? []).map((transfer) => {
              const lines = (transfers?.items ?? []).filter((item) => item.transfer_id === transfer.id);
              return (
                <li key={transfer.id}>
                  {transfer.transfer_ref || transfer.id.slice(0, 8)} · {storeName(transfer.from_store_id)} → {storeName(transfer.to_store_id)} · {transfer.status}
                  {lines.map((item) => (
                    <div key={item.id} className="muted">
                      {item.qty} × {item.title}{item.sku ? ` · ${item.sku}` : ""} · received {item.received_qty}
                      {canManage && transfer.status === "IN_TRANSIT" && item.received_qty < item.qty ? (
                        <label className="field">Receive qty
                          <input
                            value={receiveQty[item.id] ?? String(item.qty - item.received_qty)}
                            onChange={(event) => setReceiveQty((current) => ({ ...current, [item.id]: event.target.value }))}
                          />
                        </label>
                      ) : null}
                    </div>
                  ))}
                  {canManage && transfer.status === "DRAFT" ? (
                    <button className="btn" type="button" onClick={() => {
                      api(`/api/v1/staff/organizations/transfers/${transfer.id}/ship?${storeQuery}`, { method: "POST", body: "{}" })
                        .then(load)
                        .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not ship the transfer."));
                    }}>Ship</button>
                  ) : null}
                  {canManage && transfer.status === "IN_TRANSIT" ? (
                    <button className="btn" type="button" onClick={() => {
                      api(`/api/v1/staff/organizations/transfers/${transfer.id}/receive?${storeQuery}`, {
                        method: "POST",
                        body: JSON.stringify({
                          items: lines.map((item) => ({
                            id: item.id,
                            qty: Number(receiveQty[item.id] ?? item.qty - item.received_qty),
                          })),
                        }),
                      })
                        .then(load)
                        .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not receive the transfer."));
                    }}>Receive</button>
                  ) : null}
                  {canManage && (transfer.status === "DRAFT" || transfer.status === "IN_TRANSIT") ? (
                    <button className="btn" type="button" onClick={() => {
                      api(`/api/v1/staff/organizations/transfers/${transfer.id}/cancel?${storeQuery}`, { method: "POST", body: "{}" })
                        .then(load)
                        .catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not cancel the transfer."));
                    }}>Cancel</button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
