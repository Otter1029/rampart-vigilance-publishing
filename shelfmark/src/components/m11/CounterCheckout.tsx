// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useMemo, useState } from "react";
import { mobileHardwareBridge } from "@/lib/mobile-bridge";
import { isNativeShell } from "@/lib/native-shell";
import { ReceiptModal, type ReceiptView } from "./ReceiptModal";
import { SalesHistory } from "./SalesHistory";

type GiftView = { status: string; code_last4: string; current_balance_cents: number };
type CatalogHit = { id: string; title: string; sku: string; qty_on_hand: number; retail_price_cents: number | null; isbn_13: string | null; upc: string | null };
type CartLine = { key: string; catalog_item_id?: string; title: string; qty: number; unit_price_cents: number };
type CustomerHit = { id: string; display_name: string | null };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await csrfFetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : `Request failed (${response.status})`);
  return data;
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function CounterCheckout({
  storeQuery,
  taxRateBps,
  storeName,
  storeAddress,
  receiptFooter,
  onError,
  onSold,
}: {
  storeQuery: string;
  taxRateBps: number;
  storeName: string;
  storeAddress: string;
  receiptFooter: string;
  onError: (value: string) => void;
  onSold?: () => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [amount, setAmount] = useState("25.00");
  const [issuedCode, setIssuedCode] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [gift, setGift] = useState<GiftView | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [miscTitle, setMiscTitle] = useState("");
  const [miscPrice, setMiscPrice] = useState("");
  const [manualSubtotal, setManualSubtotal] = useState("");
  const [giftTender, setGiftTender] = useState("0");
  const [cashTendered, setCashTendered] = useState("");
  const [creditTender, setCreditTender] = useState("0");
  const [cardTender, setCardTender] = useState("0");
  const [authCode, setAuthCode] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerHit[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [checkoutError, setCheckoutError] = useState("");
  const [cloverActive, setCloverActive] = useState(false);
  const [useClover, setUseClover] = useState(false);
  const [salesKey, setSalesKey] = useState(0);
  const nativeTap = isNativeShell();

  useEffect(() => {
    api<{ active: boolean }>(`/api/v1/staff/payments/clover/status?${storeQuery}`)
      .then((data) => setCloverActive(data.active))
      .catch(() => setCloverActive(false));
  }, [storeQuery]);

  const subtotalCents = useMemo(() => {
    if (cart.length) return cart.reduce((sum, line) => sum + line.unit_price_cents * line.qty, 0);
    return Math.max(0, Math.round(Number(manualSubtotal || 0) * 100));
  }, [cart, manualSubtotal]);
  const taxCents = Math.round((subtotalCents * taxRateBps) / 10000);
  const totalCents = subtotalCents + taxCents;
  const giftCents = Math.max(0, Math.round(Number(giftTender || 0) * 100));
  const creditCents = Math.max(0, Math.round(Number(creditTender || 0) * 100));
  const cardCents = Math.max(0, Math.round(Number(cardTender || 0) * 100));
  const cashApplied = Math.max(0, totalCents - giftCents - creditCents - cardCents);
  const cashTenderedCents = cashApplied > 0 && cashTendered.trim() === ""
    ? cashApplied
    : Math.max(0, Math.round(Number(cashTendered || 0) * 100));
  const changeDue = cashApplied > 0 ? Math.max(0, cashTenderedCents - cashApplied) : 0;

  async function searchCatalog() {
    const trimmed = query.trim();
    if (!trimmed) return;
    try {
      const data = await api<{ items: CatalogHit[] }>(`/api/catalog?${storeQuery}&q=${encodeURIComponent(trimmed)}`);
      setHits(data.items.slice(0, 8));
      const exact = data.items.find((item) => item.sku === trimmed || item.isbn_13 === trimmed || item.upc === trimmed);
      if (exact) addItem(exact);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not search the catalog.");
    }
  }

  function addItem(item: CatalogHit) {
    setCart((current) => {
      const existing = current.find((line) => line.catalog_item_id === item.id);
      if (existing) return current.map((line) => line.catalog_item_id === item.id ? { ...line, qty: line.qty + 1 } : line);
      return [...current, { key: item.id, catalog_item_id: item.id, title: item.title, qty: 1, unit_price_cents: item.retail_price_cents ?? 0 }];
    });
    setQuery("");
    setHits([]);
  }

  function addMisc() {
    const unit = Math.round(Number(miscPrice) * 100);
    if (!miscTitle.trim() || unit < 1) {
      setCheckoutError("Enter a misc item name and price.");
      return;
    }
    setCart((current) => [...current, { key: crypto.randomUUID(), title: miscTitle.trim(), qty: 1, unit_price_cents: unit }]);
    setMiscTitle("");
    setMiscPrice("");
  }

  async function issue(cardType: "PHYSICAL" | "DIGITAL") {
    try {
      const data = await api<{ code: string | null; gift_card: GiftView }>(`/api/v1/staff/gift-cards?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ card_type: cardType, amount_cents: Math.round(Number(amount) * 100), idempotency_key: crypto.randomUUID() }),
      });
      setIssuedCode(data.code ?? "");
      setGift(data.gift_card);
      if (data.code) setLookupCode(data.code);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not issue the gift card.");
    }
  }

  async function lookup() {
    try {
      const data = await api<{ gift_card: GiftView }>(`/api/v1/staff/gift-cards/lookup?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({ code: lookupCode }),
      });
      setGift(data.gift_card);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not look up that gift card.");
    }
  }

  async function findCustomer() {
    try {
      const data = await api<{ customers: CustomerHit[] }>(`/api/customers?${storeQuery}&q=${encodeURIComponent(customerQuery)}`);
      setCustomers(data.customers ?? []);
      if (data.customers?.[0]) setCustomerId(data.customers[0].id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not search customers.");
    }
  }

  async function checkout() {
    setCheckoutError("");
    onError("");
    if (totalCents < 1) {
      setCheckoutError("Add an item or a misc amount before capturing the sale.");
      return;
    }
    if (cashApplied > 0 && cashTenderedCents < cashApplied) {
      setCheckoutError("Cash tendered must cover the cash portion of the sale.");
      return;
    }
    if (creditCents > 0 && !customerId) {
      setCheckoutError("Choose a customer before taking store credit.");
      return;
    }
    const tenderSum = giftCents + creditCents + cardCents + cashApplied;
    if (tenderSum !== totalCents) {
      setCheckoutError("Tender amounts must equal the sale total.");
      return;
    }
    try {
      const cloverTender = useClover && cloverActive;
      if (nativeTap && cardCents > 0 && !cloverTender) {
        const tap = await mobileHardwareBridge.collectTapToPayPayment({
          amountCents: cardCents,
          connectionToken: "",
          storeQuery,
        });
        if (!tap.ok) throw new Error(tap.error || "Tap to Pay failed.");
      }
      const data = await api<{ order_ref: string; receipt: ReceiptView | null }>(`/api/v1/staff/payments/checkout?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: crypto.randomUUID(),
          subtotal_cents: subtotalCents,
          tax_cents: taxCents,
          cash_tendered_cents: cashApplied > 0 ? cashTenderedCents : 0,
          change_due_cents: changeDue,
          items: cart.length
            ? cart.map((line) => ({
              catalog_item_id: line.catalog_item_id,
              qty: line.qty,
              title: line.title,
              unit_price_cents: line.unit_price_cents,
            }))
            : [{ title: "Counter sale", qty: 1, unit_price_cents: subtotalCents }],
          tenders: [
            ...(giftCents > 0 ? [{ provider: "GIFT_CARD", amount_cents: giftCents, gift_card_code: lookupCode }] : []),
            ...(creditCents > 0 ? [{ provider: "STORE_CREDIT", amount_cents: creditCents, customer_id: customerId, credit_bucket: "TRADE_IN" }] : []),
            ...(cashApplied > 0 ? [{ provider: "CASH", amount_cents: cashApplied }] : []),
            ...(cardCents > 0 ? [{ provider: cloverTender ? "CLOVER_REST_PAY" : nativeTap ? "STRIPE_CONNECT" : "EXTERNAL_TERMINAL", amount_cents: cardCents, external_auth_code: cloverTender ? undefined : authCode }] : []),
          ],
        }),
      });
      const nextReceipt = data.receipt ?? {
        order_ref: data.order_ref,
        store_name: storeName,
        store_address: storeAddress,
        created_at: new Date().toISOString(),
        subtotal_cents: subtotalCents,
        tax_cents: taxCents,
        total_cents: totalCents,
        cash_tendered_cents: cashTenderedCents,
        change_due_cents: changeDue,
        tenders: [],
        lines: cart.map((line) => ({ title: line.title, sku: null, qty: line.qty, unit_price_cents: line.unit_price_cents, line_total_cents: line.unit_price_cents * line.qty })),
        footer: receiptFooter,
      };
      setReceipt(nextReceipt);
      setCheckoutError("");
      setCart([]);
      setCashTendered("");
      setGiftTender("0");
      setCreditTender("0");
      setCardTender("0");
      setAuthCode("");
      setManualSubtotal("");
      setSalesKey((value) => value + 1);
      onSold?.();
      if (nativeTap) {
        await mobileHardwareBridge.printReceipt({
          storeName,
          address: storeAddress,
          orderRef: data.order_ref,
          lines: nextReceipt.lines.map((line) => ({ text: `${line.qty} × ${line.title}` })),
          totalLabel: money(totalCents),
          footer: receiptFooter,
        });
      }
      if (lookupCode) await lookup();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Checkout failed.");
    }
  }

  return (
    <>
      <section className="card counter-checkout">
        <p className="eyebrow">Counter checkout</p>
        <h2>Sell at the counter</h2>
        {nativeTap ? <span className="pill pill-received">Tap to Pay (Mobile)</span> : null}
        <p className="muted">Scan or search a store item, add it to the cart, and take cash, store credit, a gift card, or a card terminal. Tax uses this store’s rate.</p>
        <div className="fields">
          <label className="field span">Scan or search SKU, ISBN, or title
            <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchCatalog(); } }} />
          </label>
        </div>
        <button className="btn" type="button" onClick={() => void searchCatalog()}>Find item</button>
        {hits.map((item) => (
          <button key={item.id} className="btn" type="button" onClick={() => addItem(item)}>{item.title} · {item.sku} · {item.qty_on_hand} on hand · {money(item.retail_price_cents ?? 0)}</button>
        ))}
        {cart.length ? (
          <ul className="launch-checklist">
            {cart.map((line) => (
              <li key={line.key}>{line.qty} × {line.title} · {money(line.unit_price_cents * line.qty)}</li>
            ))}
          </ul>
        ) : <p className="muted">Cart is empty. You can also enter a misc item or a manual subtotal.</p>}
        <div className="fields">
          <label className="field">Misc item<input value={miscTitle} onChange={(event) => setMiscTitle(event.target.value)} /></label>
          <label className="field">Misc price<input value={miscPrice} onChange={(event) => setMiscPrice(event.target.value)} /></label>
          <label className="field">Manual subtotal<input value={manualSubtotal} onChange={(event) => setManualSubtotal(event.target.value)} placeholder={cart.length ? "Cart total is used" : "0.00"} disabled={cart.length > 0} /></label>
        </div>
        <button className="btn" type="button" onClick={addMisc}>Add misc item</button>
        <p>Subtotal {money(subtotalCents)} · Tax {money(taxCents)} · Total {money(totalCents)}</p>
        <div className="fields">
          <label className="field">Gift card amount<input value={giftTender} onChange={(event) => setGiftTender(event.target.value)} /></label>
          <label className="field">Gift card code<input value={lookupCode} onChange={(event) => setLookupCode(event.target.value)} placeholder="CB-XXXX-XXXX-XXXX" /></label>
          <button className="btn" type="button" onClick={() => void lookup()}>Look up gift card</button>
          <label className="field">Store credit amount<input value={creditTender} onChange={(event) => setCreditTender(event.target.value)} /></label>
          <label className="field">Customer search<input value={customerQuery} onChange={(event) => setCustomerQuery(event.target.value)} /></label>
          <label className="field">Cash tendered<input value={cashTendered} onChange={(event) => setCashTendered(event.target.value)} /></label>
          <label className="field">{useClover && cloverActive ? "Clover Terminal amount" : "Card / Square / Clover amount"}<input value={cardTender} onChange={(event) => setCardTender(event.target.value)} /></label>
          {useClover && cloverActive ? null : <label className="field">Approval code<input value={authCode} onChange={(event) => setAuthCode(event.target.value)} /></label>}
          {cloverActive ? (
            <label className="field span">
              <span>
                <input type="checkbox" checked={useClover} onChange={(event) => setUseClover(event.target.checked)} /> Clover Terminal
              </span>
            </label>
          ) : null}
        </div>
        <button className="btn" type="button" onClick={() => void findCustomer()}>Find customer</button>
        {customers.length ? (
          <label className="field">Customer
            <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
              {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.display_name || "Customer"}</option>)}
            </select>
          </label>
        ) : null}
        <p>Cash due {money(cashApplied)} · Change due {money(changeDue)}</p>
        {checkoutError ? <div className="banner">{checkoutError}</div> : null}
        {receipt ? <p className="receipt-box">Sale {receipt.order_ref} captured. Payment tender recorded.</p> : null}
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => void checkout()}>Capture sale</button>
          <button className="btn" type="button" onClick={() => setDrawerOpen(true)}>Gift Cards</button>
        </div>
      </section>
      <SalesHistory storeQuery={storeQuery} refreshKey={salesKey} onError={onError} onChanged={() => onSold?.()} />
      {receipt ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} /> : null}
      {drawerOpen ? (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside className="drawer" onClick={(event) => event.stopPropagation()} aria-label="Gift cards">
            <h2>Gift Cards</h2>
            <p className="muted">Issue a card, scan the code, and apply it to the sale. The full code is shown once.</p>
            <label className="field">Amount<input value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
            <div className="toolbar">
              <button className="btn primary" type="button" onClick={() => void issue("DIGITAL")}>Issue digital card</button>
              <button className="btn" type="button" onClick={() => void issue("PHYSICAL")}>Issue physical card</button>
            </div>
            {issuedCode ? <p className="receipt-box">Write this code on the receipt: <strong>{issuedCode}</strong></p> : null}
            <label className="field">Scan or type code<input value={lookupCode} onChange={(event) => setLookupCode(event.target.value)} /></label>
            <button className="btn" type="button" onClick={() => void lookup()}>Check balance</button>
            {gift ? <p>Card ending {gift.code_last4} · {gift.status} · {money(gift.current_balance_cents)}</p> : null}
            <button className="btn" type="button" onClick={() => setDrawerOpen(false)}>Close</button>
          </aside>
        </div>
      ) : null}
    </>
  );
}
