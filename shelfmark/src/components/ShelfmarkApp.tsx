// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CameraScan } from "./CameraScan";

type Screen = "floor" | "trade" | "sell" | "orders" | "settings";

type Store = {
  id: string;
  slug: string;
  display_name: string;
  address: string;
  square_location_name: string;
  square_location_id: string | null;
  tax_rate_bps: number;
};

type Item = {
  id: string;
  sku: string;
  title: string;
  author: string | null;
  isbn_13: string | null;
  upc: string | null;
  item_type: string;
  condition_grade: string | null;
  qty_on_hand: number;
  retail_price_cents: number | null;
  cost_cents: number | null;
  shelf_section: string | null;
  shelf_bin: string | null;
  online_eligible: boolean;
  is_sample: boolean;
  cover_url: string | null;
};

type Bootstrap = {
  viewer: { name: string; simulated: boolean; stage: string };
  role: string;
  store: Store;
  stores: Store[];
  stats: { titles: number; units: number; retailCents: number; online: number; samples: number; delist: number };
  square: { connected: boolean; locationId: string | null; locationName: string; tokenHint: string | null };
};

type Lookup = {
  normalized: { lookup: string; isbn13: string | null; kind: string };
  local: Item[];
  metadata: null | {
    title: string;
    author: string | null;
    publisher: string | null;
    publication_year: number | null;
    binding: string | null;
    cover_url: string | null;
    category: string | null;
    list_price_cents: number | null;
    metadata_source: string;
  };
  onHand: number;
  wishlists: Array<{ request_id: string; customer_name: string; preferred_contact: string; title: string }>;
  suggestedCategory: string;
  recent: Array<{ code: string; title: string | null; result: string; created_at: string }>;
};

type TradeLine = {
  code: string;
  isbn_13: string;
  title: string;
  author: string;
  publisher: string;
  publication_year: number | null;
  binding: string;
  cover_url: string;
  metadata_source: string;
  list_cents: number;
  condition_grade: string;
  buyback_category: string;
  accepted: boolean;
  onHand: number;
  creditCents: number;
  cashCents: number;
  shelfPriceCents: number;
  note: string;
  wishlists: Array<{ request_id: string; customer_name: string; preferred_contact: string }>;
};

const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function ShelfmarkApp() {
  const [screen, setScreen] = useState<Screen>("floor");
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [storeSlug, setStoreSlug] = useState("");

  const reload = useCallback(async (slug?: string) => {
    const query = slug || storeSlug ? `?store=${encodeURIComponent(slug || storeSlug)}` : "";
    const data = await api<Bootstrap>(`/api/bootstrap${query}`);
    setBoot(data);
    setStoreSlug(data.store.slug);
  }, [storeSlug]);

  useEffect(() => {
    reload().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load the store."));
  }, [reload]);

  const storeQuery = boot ? `store=${encodeURIComponent(boot.store.slug)}` : "";

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <strong>Shelfmark</strong>
          <span>{boot ? `${boot.store.display_name} · ${boot.store.address}` : "Loading flagship store…"}</span>
        </div>
        <div>
          <div>{boot?.viewer.name ?? ""}{boot?.viewer.simulated ? " · local preview" : ""}</div>
          <div className="muted" style={{ color: "#d5e4db" }}>{boot ? `${boot.role.replaceAll("_", " ")} · Square ${boot.square.connected ? "connected" : "CSV ready"}` : ""}</div>
        </div>
      </header>
      <nav className="nav">
        {([
          ["floor", "Floor inventory"],
          ["trade", "Trade-in desk"],
          ["sell", "Sell & sync"],
          ["orders", "Orders & requests"],
          ["settings", "Store settings"],
        ] as Array<[Screen, string]>).map(([id, label]) => (
          <button key={id} className={screen === id ? "active" : ""} type="button" onClick={() => setScreen(id)}>{label}</button>
        ))}
        {boot && boot.stores.length > 1 ? (
          <select value={boot.store.slug} onChange={(event) => { setStoreSlug(event.target.value); void reload(event.target.value); }}>
            {boot.stores.map((store) => <option key={store.slug} value={store.slug}>{store.display_name}</option>)}
          </select>
        ) : null}
      </nav>
      <main>
        {error ? <div className="banner">{error}</div> : null}
        {boot?.viewer.stage === "preview" ? <div className="banner">Preview is read-only. Open the published app to save scans, trade-ins, and orders.</div> : null}
        {boot && boot.stats.samples > 0 ? (
          <div className="banner">
            Sample floor is loaded and labeled Sample. Clear it before scanning real Ingram inventory.
            <button className="btn copper" style={{ marginLeft: 10 }} type="button" onClick={() => {
              api("/api/sample", { method: "POST" }).then(() => reload()).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not clear sample data."));
            }}>Clear sample data / start clean floor scan</button>
          </div>
        ) : null}
        {boot && screen === "floor" ? <FloorScreen storeQuery={storeQuery} stats={boot.stats} onChanged={() => reload()} onError={setError} /> : null}
        {boot && screen === "trade" ? <TradeScreen storeQuery={storeQuery} onChanged={() => reload()} onError={setError} /> : null}
        {boot && screen === "sell" ? <SellScreen storeQuery={storeQuery} boot={boot} onError={setError} /> : null}
        {boot && screen === "orders" ? <OrdersScreen storeQuery={storeQuery} onChanged={() => reload()} onError={setError} /> : null}
        {boot && screen === "settings" ? <SettingsScreen storeQuery={storeQuery} boot={boot} onChanged={() => reload()} onError={setError} /> : null}
      </main>
      <footer>
        © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved. Shelfmark is proprietary bookstore software. Flagship deployment: The Printed Page, Ingram, TX.
      </footer>
    </div>
  );
}

function FloorScreen({ storeQuery, stats, onChanged, onError }: { storeQuery: string; stats: Bootstrap["stats"]; onChanged: () => void; onError: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [form, setForm] = useState({
    item_type: "book_new",
    title: "",
    author: "",
    publisher: "",
    publication_year: "",
    binding: "",
    condition_grade: "NEW",
    shelf_section: "",
    shelf_bin: "",
    qty_on_hand: "1",
    cost: "",
    retail: "",
    online_eligible: false,
    cover_url: "",
    category: "",
    metadata_source: "manual",
    isbn_13: "",
  });

  const loadItems = useCallback(async () => {
    const params = new URLSearchParams(storeQuery);
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    const data = await api<{ items: Item[] }>(`/api/catalog?${params.toString()}`);
    setItems(data.items);
  }, [q, storeQuery, type]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { loadItems().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load inventory.")); }, [loadItems, onError]);

  const runLookup = useCallback(async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      const data = await api<Lookup>(`/api/lookup?${storeQuery}`, { method: "POST", body: JSON.stringify({ code: trimmed }) });
      setLookup(data);
      const meta = data.metadata;
      const local = data.local[0];
      setForm((current) => ({
        ...current,
        item_type: data.normalized.isbn13 ? current.item_type : "convenience_packaged",
        title: meta?.title || local?.title || current.title,
        author: meta?.author || local?.author || "",
        publisher: meta?.publisher || "",
        publication_year: meta?.publication_year ? String(meta.publication_year) : "",
        binding: meta?.binding || "",
        retail: meta?.list_price_cents ? (meta.list_price_cents / 100).toFixed(2) : local?.retail_price_cents ? (local.retail_price_cents / 100).toFixed(2) : current.retail,
        cover_url: meta?.cover_url || "",
        category: meta?.category || "",
        metadata_source: meta?.metadata_source || "manual",
        isbn_13: data.normalized.isbn13 || "",
        condition_grade: current.item_type === "book_used" ? "VG" : "NEW",
      }));
      setCode("");
      inputRef.current?.focus();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lookup failed.");
    }
  }, [onError, storeQuery]);

  async function saveItem() {
    try {
      await api(`/api/catalog?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          code,
          publication_year: form.publication_year ? Number(form.publication_year) : null,
          qty_on_hand: Number(form.qty_on_hand || 1),
          cost_cents: form.cost ? Math.round(Number(form.cost) * 100) : null,
          retail_price_cents: form.retail ? Math.round(Number(form.retail) * 100) : null,
        }),
      });
      setLookup(null);
      await loadItems();
      onChanged();
      inputRef.current?.focus();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save item.");
    }
  }

  async function adjust(id: string, action: "adjust" | "sold", delta?: number) {
    try {
      await api(`/api/catalog/${id}?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ action, delta }) });
      await loadItems();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update quantity.");
    }
  }

  return (
    <>
      <div className="stats">
        <div className="stat"><span className="muted">Titles</span><b>{stats.titles}</b></div>
        <div className="stat"><span className="muted">Units on hand</span><b>{stats.units}</b></div>
        <div className="stat"><span className="muted">Inventory retail</span><b>{money(stats.retailCents)}</b></div>
        <div className="stat"><span className="muted">Online eligible</span><b>{stats.online}</b></div>
      </div>
      <section className="card">
        <h2>Scan the floor</h2>
        <p className="muted">USB or Bluetooth scanners type into this field and press Enter. ISBN-10 is converted to ISBN-13 automatically.</p>
        <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void runLookup(code); }}>
          <input ref={inputRef} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scan or type ISBN, UPC, PLU, or SKU" autoFocus />
          <button className="btn primary" type="submit">Look up</button>
          <CameraScan onCode={(value) => { setCode(value); void runLookup(value); }} />
        </form>
        {lookup?.wishlists?.length ? (
          <div className="banner match">
            Customer request match: {lookup.wishlists.map((row) => `${row.request_id} — ${row.customer_name} — ${row.preferred_contact}`).join("; ")}
          </div>
        ) : null}
        {lookup ? (
          <div className="grid-2">
            <div>
              <div style={{ display: "flex", gap: 12 }}>
                {form.cover_url.startsWith("https://") ? (
                  // External Open Library / Google Books cover URLs are not known at build time.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="cover" src={form.cover_url} alt="" />
                ) : null}
                <div>
                  <strong>{form.title || "No catalog match yet"}</strong>
                  <div className="muted">{form.author || "Author unknown"} · {lookup.normalized.isbn13 || lookup.normalized.lookup}</div>
                  <div className="muted">On hand: {lookup.onHand} · Source: {form.metadata_source.replaceAll("_", " ")}</div>
                </div>
              </div>
              {lookup.local.length ? <p>Already in this store: {lookup.local.map((item) => `${item.sku} (${item.qty_on_hand})`).join(", ")}</p> : <p className="muted">Not in this store yet. Confirm the fields and add it.</p>}
            </div>
            <div className="fields">
              <label className="field">Item type
                <select value={form.item_type} onChange={(event) => setForm({ ...form, item_type: event.target.value, condition_grade: event.target.value === "book_new" ? "NEW" : event.target.value === "book_used" ? "VG" : "" })}>
                  <option value="book_new">New book</option>
                  <option value="book_used">Used book</option>
                  <option value="convenience_packaged">Coffee / convenience / merch UPC</option>
                  <option value="merch_gift">Gift / merch</option>
                </select>
              </label>
              <label className="field">Condition
                <select value={form.condition_grade} onChange={(event) => setForm({ ...form, condition_grade: event.target.value })}>
                  <option value="NEW">New</option>
                  <option value="LN">Like New</option>
                  <option value="VG">Very Good</option>
                  <option value="G">Good</option>
                  <option value="A">Acceptable</option>
                </select>
              </label>
              <label className="field span">Title<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
              <label className="field">Author<input value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })} /></label>
              <label className="field">Publisher<input value={form.publisher} onChange={(event) => setForm({ ...form, publisher: event.target.value })} /></label>
              <label className="field">Shelf section<input value={form.shelf_section} onChange={(event) => setForm({ ...form, shelf_section: event.target.value })} /></label>
              <label className="field">Bin<input value={form.shelf_bin} onChange={(event) => setForm({ ...form, shelf_bin: event.target.value })} /></label>
              <label className="field">Quantity<input value={form.qty_on_hand} onChange={(event) => setForm({ ...form, qty_on_hand: event.target.value })} /></label>
              <label className="field">Cost<input value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></label>
              <label className="field">Retail price<input value={form.retail} onChange={(event) => setForm({ ...form, retail: event.target.value })} /></label>
              <label className="field">Eligible for online sale
                <select value={form.online_eligible ? "yes" : "no"} onChange={(event) => setForm({ ...form, online_eligible: event.target.value === "yes" })}>
                  <option value="no">In store only</option>
                  <option value="yes">Eligible for online sale</option>
                </select>
              </label>
              <button className="btn primary" type="button" onClick={() => void saveItem()}>Add to inventory</button>
            </div>
          </div>
        ) : null}
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <div className="toolbar">
          <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search title, author, SKU, ISBN" />
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All types</option>
            <option value="book_new">New books</option>
            <option value="book_used">Used books</option>
            <option value="convenience_packaged">Convenience</option>
          </select>
        </div>
        <table>
          <thead><tr><th>Item</th><th>SKU</th><th>Condition</th><th>Shelf</th><th>Qty</th><th>Retail</th><th></th></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.title}{item.is_sample ? " · sample" : ""}<div className="muted">{item.author}</div></td>
                <td>{item.sku}</td>
                <td>{item.condition_grade || "—"}</td>
                <td>{[item.shelf_section, item.shelf_bin].filter(Boolean).join(" / ") || "—"}</td>
                <td>{item.qty_on_hand}</td>
                <td>{money(item.retail_price_cents)}</td>
                <td className="row-actions">
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", 1)}>+1</button>
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "adjust", -1)}>-1</button>
                  <button className="btn" type="button" onClick={() => void adjust(item.id, "sold")}>Mark sold</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function TradeScreen({ storeQuery, onChanged, onError }: { storeQuery: string; onChanged: () => void; onError: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [seller, setSeller] = useState("");
  const [payout, setPayout] = useState("STORE_CREDIT");
  const [cashApproved, setCashApproved] = useState(false);
  const [lines, setLines] = useState<TradeLine[]>([]);
  const [receipt, setReceipt] = useState("");

  useEffect(() => { inputRef.current?.focus(); }, []);

  const totals = useMemo(() => ({
    credit: lines.filter((line) => line.accepted).reduce((sum, line) => sum + line.creditCents, 0),
    cash: lines.filter((line) => line.accepted).reduce((sum, line) => sum + line.cashCents, 0),
    accepted: lines.filter((line) => line.accepted).length,
    rejected: lines.filter((line) => !line.accepted).length,
  }), [lines]);

  async function requote(next: TradeLine[]) {
    const data = await api<{ quotes: Array<{ creditCents: number; cashCents: number; shelfPriceCents: number; note: string; onHand: number; wishlists: TradeLine["wishlists"]; accepted: boolean }> }>(
      `/api/trade-in?${storeQuery}`,
      { method: "POST", body: JSON.stringify({ action: "quote", lines: next }) },
    );
    setLines(next.map((line, index) => ({
      ...line,
      creditCents: data.quotes[index]?.creditCents ?? 0,
      cashCents: data.quotes[index]?.cashCents ?? 0,
      shelfPriceCents: data.quotes[index]?.shelfPriceCents ?? 0,
      note: data.quotes[index]?.note ?? "",
      onHand: data.quotes[index]?.onHand ?? 0,
      wishlists: data.quotes[index]?.wishlists ?? [],
      accepted: line.condition_grade === "REJECT_DONATE" ? false : line.accepted,
    })));
  }

  async function scan(value: string) {
    try {
      const data = await api<Lookup>(`/api/lookup?${storeQuery}`, { method: "POST", body: JSON.stringify({ code: value }) });
      const meta = data.metadata;
      const line: TradeLine = {
        code: value,
        isbn_13: data.normalized.isbn13 || "",
        title: meta?.title || data.local[0]?.title || value,
        author: meta?.author || "",
        publisher: meta?.publisher || "",
        publication_year: meta?.publication_year ?? null,
        binding: meta?.binding || "",
        cover_url: meta?.cover_url || "",
        metadata_source: meta?.metadata_source || "manual",
        list_cents: meta?.list_price_cents || 1500,
        condition_grade: "VG",
        buyback_category: data.suggestedCategory || "OTHER",
        accepted: true,
        onHand: data.onHand,
        creditCents: 0,
        cashCents: 0,
        shelfPriceCents: 0,
        note: "",
        wishlists: data.wishlists,
      };
      await requote([line, ...lines]);
      setCode("");
      inputRef.current?.focus();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Trade-in scan failed.");
    }
  }

  async function acceptBatch() {
    try {
      const data = await api<{ buybackNumber: string; creditCents: number; cashCents: number; acceptedCount: number }>(`/api/trade-in?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ seller_display_name: seller, payout_method: payout, cash_approved: cashApproved, lines }),
      });
      setReceipt(`${data.buybackNumber}: ${data.acceptedCount} accepted. Store credit ${money(data.creditCents)}. Cash ${money(data.cashCents)}.`);
      setLines([]);
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not accept the batch.");
    }
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Used-book buy desk</h2>
        <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void scan(code); }}>
          <input ref={inputRef} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scan the next used book" />
          <button className="btn primary" type="submit">Add to batch</button>
          <CameraScan onCode={(value) => void scan(value)} />
        </form>
        {lines.map((line, index) => (
          <div key={`${line.code}-${index}`} className="card" style={{ marginBottom: 8 }}>
            <strong>{line.title}</strong>
            <div className="muted">{line.author} · on hand {line.onHand} · shelf {money(line.shelfPriceCents)}</div>
            {line.wishlists.length ? <div className="banner match">Wishlist: {line.wishlists.map((row) => `${row.request_id} ${row.customer_name}`).join(", ")}</div> : null}
            <div className="fields">
              <label className="field">Grade
                <select value={line.condition_grade} onChange={(event) => {
                  const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, condition_grade: event.target.value, accepted: event.target.value !== "REJECT_DONATE" } : row);
                  void requote(next);
                }}>
                  <option value="LN">Like New</option>
                  <option value="VG">Very Good</option>
                  <option value="G">Good</option>
                  <option value="A">Acceptable</option>
                  <option value="REJECT_DONATE">Reject / donate</option>
                </select>
              </label>
              <label className="field">Category
                <select value={line.buyback_category} onChange={(event) => {
                  const next = lines.map((row, rowIndex) => rowIndex === index ? { ...row, buyback_category: event.target.value } : row);
                  void requote(next);
                }}>
                  <option value="HILL_COUNTRY_TEXAS_HISTORY">Hill Country & Texas History</option>
                  <option value="MILITARY_VETERAN_NONFICTION">Military & Veteran</option>
                  <option value="WESTERNS">Westerns</option>
                  <option value="POPULAR_FICTION_MYSTERY_SCIFI">Fiction / Mystery / Sci-Fi</option>
                  <option value="CLASSICS_LITERARY">Classics</option>
                  <option value="KIDS_YA">Kids & YA</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
            </div>
            <p className="muted">{line.note} Credit {money(line.creditCents)} · Cash {money(line.cashCents)}</p>
            <button className="btn" type="button" onClick={() => setLines(lines.filter((_, rowIndex) => rowIndex !== index))}>Remove</button>
          </div>
        ))}
      </section>
      <aside className="card">
        <h2>Batch payout</h2>
        <label className="field">Seller name<input value={seller} onChange={(event) => setSeller(event.target.value)} /></label>
        <label className="field">Payout
          <select value={payout} onChange={(event) => setPayout(event.target.value)}>
            <option value="STORE_CREDIT">Store credit</option>
            <option value="CASH_EXCEPTION">Cash exception</option>
          </select>
        </label>
        {payout === "CASH_EXCEPTION" ? (
          <label className="field"><span><input type="checkbox" checked={cashApproved} onChange={(event) => setCashApproved(event.target.checked)} /> Owner approved cash</span></label>
        ) : null}
        <p>Accepted {totals.accepted} · Rejected {totals.rejected}</p>
        <p>Store credit {money(totals.credit)}</p>
        <p>Cash {money(payout === "CASH_EXCEPTION" ? totals.cash : 0)}</p>
        <button className="btn primary" type="button" disabled={!lines.length} onClick={() => void acceptBatch()}>Accept batch</button>
        {receipt ? <p className="banner match">{receipt}</p> : null}
      </aside>
    </div>
  );
}

function SellScreen({ storeQuery, boot, onError }: { storeQuery: string; boot: Bootstrap; onError: (value: string) => void }) {
  const [settings, setSettings] = useState<{ log: Array<{ kind: string; status: string; detail: string | null; created_at: string }>; hooks: Array<{ square_event_id: string; event_type: string; signature_valid: boolean; process_error: string | null }>; webhookPath: string } | null>(null);
  const [pushNote, setPushNote] = useState("");

  useEffect(() => {
    api<typeof settings>(`/api/settings?${storeQuery}`).then(setSettings).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load sync status."));
  }, [onError, storeQuery]);

  function download(kind: string) {
    window.location.href = `/api/export/${kind}?${storeQuery}`;
  }

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Square and marketplace exports</h2>
        <p className="muted">Square stays the register. Download the Item Library CSV and import it in Square today. Marketplace files include only in-stock items marked eligible for online sale.</p>
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => download("square")}>Square bulk import CSV</button>
          <button className="btn" type="button" onClick={() => download("amazon")}>Amazon CSV</button>
          <button className="btn" type="button" onClick={() => download("ebay")}>eBay CSV</button>
          <button className="btn" type="button" onClick={() => download("abebooks")}>AbeBooks CSV</button>
        </div>
        <p>Delist alerts waiting: {boot.stats.delist}</p>
      </section>
      <section className="card">
        <h2>Square live sync</h2>
        <p>{boot.square.connected ? `Connected to location ${boot.square.locationId}` : "Not connected. CSV export works without a token."}</p>
        <ol>
          <li>In Settings, save the Square location ID and access token, or bind SQUARE_ACCESS_TOKEN and SQUARE_LOCATION_ID as app secrets.</li>
          <li>Push the catalog after you review the CSV.</li>
          <li>Point a Square webhook for inventory.count.updated at <code>{settings?.webhookPath ?? "/api/webhooks/square"}</code>. Square can deliver webhooks only when this app is published as public, because Square cannot sign in.</li>
        </ol>
        <button className="btn primary" type="button" onClick={() => {
          api<{ pushed: number; skipped: string }>(`/api/square/push?${storeQuery}`, { method: "POST" })
            .then((result) => setPushNote(result.skipped || `Pushed ${result.pushed} items.`))
            .catch((err: unknown) => onError(err instanceof Error ? err.message : "Square push failed."));
        }}>Push catalog to Square</button>
        {pushNote ? <p>{pushNote}</p> : null}
        <h3>Sync log</h3>
        <ul>{(settings?.log ?? []).map((row, index) => <li key={index}>{row.kind}: {row.status} — {row.detail}</li>)}</ul>
        <h3>Webhook log</h3>
        <ul>{(settings?.hooks ?? []).map((row) => <li key={row.square_event_id}>{row.event_type} · {row.signature_valid ? "signed" : "unsigned"} {row.process_error ?? ""}</li>)}</ul>
      </section>
    </div>
  );
}

function OrdersScreen({ storeQuery, onChanged, onError }: { storeQuery: string; onChanged: () => void; onError: (value: string) => void }) {
  const [orders, setOrders] = useState<Array<{ id: string; po_number: string; status: string; vendor_name: string; distributor_channel: string }>>([]);
  const [lines, setLines] = useState<Array<{ id: string; purchase_order_id: string; description: string; isbn_13: string | null; qty_ordered: number; qty_received: number; backorder_since: string | null }>>([]);
  const [vendors, setVendors] = useState<Array<{ id: string; vendor_name: string }>>([]);
  const [returns, setReturns] = useState<Array<{ id: string; return_number: string; status: string; vendor_name: string; qty: number }>>([]);
  const [requests, setRequests] = useState<Array<{ id: string; request_id: string; customer_name: string; title: string; status: string; preferred_contact: string; is_sample: boolean }>>([]);
  const [selected, setSelected] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [isbn, setIsbn] = useState("");
  const [qty, setQty] = useState("1");
  const [receiveCode, setReceiveCode] = useState("");
  const [customer, setCustomer] = useState({ customer_name: "", title: "", isbn_13: "", preferred_contact: "CALL", request_type: "NEW_SPECIAL_ORDER", phone: "" });
  const [returnForm, setReturnForm] = useState({ vendor_id: "", isbn_13: "", qty: "1", reason: "SLOW_SELLER_60_90" });

  const load = useCallback(async () => {
    const data = await api<{ orders: typeof orders; lines: typeof lines; vendors: typeof vendors; returns: typeof returns }>(`/api/orders?${storeQuery}`);
    setOrders(data.orders);
    setLines(data.lines);
    setVendors(data.vendors);
    setReturns(data.returns);
    setVendorId((current) => current || data.vendors[0]?.id || "");
    setSelected((current) => current || data.orders[0]?.id || "");
    setReturnForm((current) => ({ ...current, vendor_id: current.vendor_id || data.vendors[0]?.id || "" }));
    const wishes = await api<{ requests: typeof requests }>(`/api/wishlists?${storeQuery}`);
    setRequests(wishes.requests);
  }, [storeQuery]);

  useEffect(() => { load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not load orders.")); }, [load, onError]);

  const selectedLines = lines.filter((line) => line.purchase_order_id === selected);

  async function run(body: Record<string, unknown>) {
    try {
      const result = await api<{ wishlists?: Array<{ request_id: string; customer_name: string; preferred_contact: string }> }>(`/api/orders?${storeQuery}`, { method: "POST", body: JSON.stringify(body) });
      if (result.wishlists?.length) onError(`Customer request match: ${result.wishlists.map((row) => `${row.request_id} — ${row.customer_name} — ${row.preferred_contact}`).join("; ")}`);
      await load();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Order action failed.");
    }
  }

  return (
    <>
      <div className="grid-2">
        <section className="card">
          <h2>Purchase orders</h2>
          <div className="toolbar">
            <select value={vendorId} onChange={(event) => setVendorId(event.target.value)}>
              {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.vendor_name}</option>)}
            </select>
            <button className="btn primary" type="button" onClick={() => void run({ action: "create", vendor_id: vendorId })}>New PO</button>
          </div>
          <ul>
            {orders.map((order) => (
              <li key={order.id}>
                <button className="btn" type="button" onClick={() => setSelected(order.id)}>{order.po_number}</button> {order.vendor_name} · {order.status}
              </li>
            ))}
          </ul>
          {selected ? (
            <>
              <div className="toolbar">
                <input value={isbn} onChange={(event) => setIsbn(event.target.value)} placeholder="ISBN-13 or SKU" />
                <input value={qty} onChange={(event) => setQty(event.target.value)} style={{ width: 70 }} />
                <button className="btn" type="button" onClick={() => void run({ action: "add-line", purchase_order_id: selected, isbn_13: isbn, description: isbn, qty_ordered: Number(qty), unit_list_cents: 1899 })}>Add line</button>
                <button className="btn" type="button" onClick={() => void run({ action: "approve", purchase_order_id: selected })}>Approve</button>
                <button className="btn" type="button" onClick={() => void run({ action: "submit", purchase_order_id: selected })}>Mark submitted</button>
                <a className="btn" href={`/api/export/ingram?${storeQuery}&po=${selected}`}>Ingram CSV</a>
              </div>
              <table>
                <thead><tr><th>Line</th><th>Ordered</th><th>Received</th><th></th></tr></thead>
                <tbody>
                  {selectedLines.map((line) => (
                    <tr key={line.id}>
                      <td>{line.description}<div className="muted">{line.isbn_13}</div></td>
                      <td>{line.qty_ordered}</td>
                      <td>{line.qty_received}{line.backorder_since ? " · backorder" : ""}</td>
                      <td><button className="btn" type="button" onClick={() => void run({ action: "backorder", line_id: line.id, backorder_action: "HOLD" })}>Hold backorder</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void run({ action: "receive", purchase_order_id: selected, code: receiveCode, qty: 1 }); setReceiveCode(""); }}>
                <input value={receiveCode} onChange={(event) => setReceiveCode(event.target.value)} placeholder="Scan arriving ISBN to receive" />
                <button className="btn primary" type="submit">Receive scan</button>
              </form>
            </>
          ) : null}
        </section>
        <section className="card">
          <h2>Customer requests</h2>
          <div className="fields">
            <label className="field">Customer<input value={customer.customer_name} onChange={(event) => setCustomer({ ...customer, customer_name: event.target.value })} /></label>
            <label className="field">Title<input value={customer.title} onChange={(event) => setCustomer({ ...customer, title: event.target.value })} /></label>
            <label className="field">ISBN-13<input value={customer.isbn_13} onChange={(event) => setCustomer({ ...customer, isbn_13: event.target.value })} /></label>
            <label className="field">Contact
              <select value={customer.preferred_contact} onChange={(event) => setCustomer({ ...customer, preferred_contact: event.target.value })}>
                <option>CALL</option><option>TEXT</option><option>EMAIL</option>
              </select>
            </label>
          </div>
          <button className="btn primary" type="button" onClick={() => {
            api(`/api/wishlists?${storeQuery}`, { method: "POST", body: JSON.stringify(customer) }).then(() => load()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save request."));
          }}>Save request</button>
          <ul>
            {requests.map((row) => (
              <li key={row.id}>{row.request_id} · {row.customer_name} · {row.title} · {row.status}{row.is_sample ? " · sample" : ""}
                <button className="btn" type="button" onClick={() => api(`/api/wishlists?${storeQuery}`, { method: "PATCH", body: JSON.stringify({ id: row.id, status: "NOTIFIED" }) }).then(() => load())}>Mark notified</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="card" style={{ marginTop: 14 }}>
        <h2>Vendor returns</h2>
        <div className="toolbar">
          <select value={returnForm.vendor_id} onChange={(event) => setReturnForm({ ...returnForm, vendor_id: event.target.value })}>
            {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.vendor_name}</option>)}
          </select>
          <input value={returnForm.isbn_13} onChange={(event) => setReturnForm({ ...returnForm, isbn_13: event.target.value })} placeholder="ISBN" />
          <button className="btn" type="button" onClick={() => {
            api(`/api/returns?${storeQuery}`, { method: "POST", body: JSON.stringify({ ...returnForm, qty: Number(returnForm.qty) }) }).then(() => load()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not log return."));
          }}>Log return</button>
        </div>
        <ul>{returns.map((row) => <li key={row.id}>{row.return_number} · {row.vendor_name} · {row.status} · qty {row.qty}</li>)}</ul>
      </section>
    </>
  );
}

function SettingsScreen({ storeQuery, boot, onChanged, onError }: { storeQuery: string; boot: Bootstrap; onChanged: () => void; onError: (value: string) => void }) {
  const [form, setForm] = useState({
    display_name: boot.store.display_name,
    address: boot.store.address,
    square_location_name: boot.store.square_location_name,
    square_location_id: boot.square.locationId ?? "",
    square_access_token: "",
    square_webhook_signature_key: "",
    google_books_api_key: "",
    square_environment: "production",
  });
  const [newStore, setNewStore] = useState({ display_name: "", slug: "", address: "" });

  return (
    <div className="grid-2">
      <section className="card">
        <h2>Store and Square</h2>
        <p className="muted">The app runs without Square credentials. CSV export stays available. Tokens are stored on the server and never shown back in full.</p>
        <div className="fields">
          <label className="field">Store name<input value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} /></label>
          <label className="field span">Address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
          <label className="field">Square location name<input value={form.square_location_name} onChange={(event) => setForm({ ...form, square_location_name: event.target.value })} /></label>
          <label className="field">Square location ID<input value={form.square_location_id} onChange={(event) => setForm({ ...form, square_location_id: event.target.value })} /></label>
          <label className="field span">Square access token<input type="password" value={form.square_access_token} onChange={(event) => setForm({ ...form, square_access_token: event.target.value })} placeholder={boot.square.tokenHint ?? "Paste token to connect"} /></label>
          <label className="field span">Webhook signature key<input type="password" value={form.square_webhook_signature_key} onChange={(event) => setForm({ ...form, square_webhook_signature_key: event.target.value })} /></label>
          <label className="field span">Google Books API key<input type="password" value={form.google_books_api_key} onChange={(event) => setForm({ ...form, google_books_api_key: event.target.value })} /></label>
          <label className="field">Square environment
            <select value={form.square_environment} onChange={(event) => setForm({ ...form, square_environment: event.target.value })}>
              <option value="production">Production</option>
              <option value="sandbox">Sandbox</option>
            </select>
          </label>
        </div>
        <button className="btn primary" type="button" onClick={() => {
          api(`/api/settings?${storeQuery}`, { method: "PATCH", body: JSON.stringify(form) }).then(() => onChanged()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not save settings."));
        }}>Save settings</button>
      </section>
      <section className="card">
        <h2>Add another store</h2>
        <p className="muted">Each store keeps its own inventory, trade-ins, purchase orders, and customer requests.</p>
        <div className="fields">
          <label className="field">Name<input value={newStore.display_name} onChange={(event) => setNewStore({ ...newStore, display_name: event.target.value })} /></label>
          <label className="field">Slug<input value={newStore.slug} onChange={(event) => setNewStore({ ...newStore, slug: event.target.value })} placeholder="second-store" /></label>
          <label className="field span">Address<input value={newStore.address} onChange={(event) => setNewStore({ ...newStore, address: event.target.value })} /></label>
        </div>
        <button className="btn" type="button" onClick={() => {
          api(`/api/stores?${storeQuery}`, { method: "POST", body: JSON.stringify(newStore) }).then(() => onChanged()).catch((err: unknown) => onError(err instanceof Error ? err.message : "Could not add store."));
        }}>Add store</button>
      </section>
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
