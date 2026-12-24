// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useEffect, useState } from "react";
import { mobileHardwareBridge } from "@/lib/mobile-bridge";
import { isNativeShell } from "@/lib/native-shell";

type GiftView = { status: string; code_last4: string; current_balance_cents: number };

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

export function CounterCheckout({ storeQuery, onError }: { storeQuery: string; onError: (value: string) => void }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [amount, setAmount] = useState("25.00");
  const [issuedCode, setIssuedCode] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [gift, setGift] = useState<GiftView | null>(null);
  const [sale, setSale] = useState("18.00");
  const [tax, setTax] = useState("1.49");
  const [giftTender, setGiftTender] = useState("10.00");
  const [externalTender, setExternalTender] = useState("9.49");
  const [authCode, setAuthCode] = useState("A1B2");
  const [receipt, setReceipt] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [cloverActive, setCloverActive] = useState(false);
  const [useClover, setUseClover] = useState(false);
  const nativeTap = isNativeShell();

  useEffect(() => {
    api<{ active: boolean }>(`/api/v1/staff/payments/clover/status?${storeQuery}`)
      .then((data) => setCloverActive(data.active))
      .catch(() => setCloverActive(false));
  }, [storeQuery]);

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

  async function checkout() {
    const subtotal = Math.round(Number(sale) * 100);
    const taxCents = Math.round(Number(tax) * 100);
    const giftCents = Math.round(Number(giftTender) * 100);
    const externalCents = Math.round(Number(externalTender) * 100);
    const cloverTender = useClover && cloverActive;
    setCheckoutError("");
    setReceipt("");
    onError("");
    try {
      if (nativeTap && externalCents > 0 && !cloverTender) {
        const tap = await mobileHardwareBridge.collectTapToPayPayment({
          amountCents: externalCents,
          connectionToken: "",
          storeQuery,
        });
        if (!tap.ok) throw new Error(tap.error || "Tap to Pay failed.");
      }
      const data = await api<{ order_ref: string }>(`/api/v1/staff/payments/checkout?${storeQuery}`, {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: crypto.randomUUID(),
          subtotal_cents: subtotal,
          tax_cents: taxCents,
          tenders: [
            ...(giftCents > 0 ? [{ provider: "GIFT_CARD", amount_cents: giftCents, gift_card_code: lookupCode }] : []),
            ...(externalCents > 0 ? [{ provider: cloverTender ? "CLOVER_REST_PAY" : nativeTap ? "STRIPE_CONNECT" : "EXTERNAL_TERMINAL", amount_cents: externalCents, external_auth_code: cloverTender ? undefined : authCode }] : []),
          ],
        }),
      });
      const recorded = [
        giftCents > 0 ? "gift card" : "",
        externalCents > 0 ? (cloverTender ? "Clover Terminal" : "external terminal") : "",
      ].filter(Boolean);
      const tenderCopy = recorded.length === 2
        ? `${recorded[0]} and ${recorded[1]} tenders recorded.`
        : `${recorded[0] || "sale"} tender recorded.`;
      setReceipt(`Sale ${data.order_ref} captured. ${tenderCopy.charAt(0).toUpperCase()}${tenderCopy.slice(1)}`);
      if (nativeTap) {
        await mobileHardwareBridge.printReceipt({
          storeName: "The Printed Page",
          address: "610 Highway 39, Unit B, Ingram, TX 78025",
          orderRef: data.order_ref,
          lines: [{ text: "Thank you for shopping with us." }],
          totalLabel: money(subtotal + taxCents),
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
        <h2>Split-tender sale</h2>
        {nativeTap ? <span className="pill pill-received">Tap to Pay (Mobile)</span> : null}
        <p className="muted">Take a gift card, then finish the rest on the external terminal, Clover Terminal, Square, or Stripe sandbox. Totals must match to the cent.</p>
        <div className="fields">
          <label className="field">Subtotal<input value={sale} onChange={(event) => setSale(event.target.value)} /></label>
          <label className="field">Tax<input value={tax} onChange={(event) => setTax(event.target.value)} /></label>
          <label className="field">Gift card amount<input value={giftTender} onChange={(event) => setGiftTender(event.target.value)} /></label>
          <label className="field">Gift card code<input value={lookupCode} onChange={(event) => setLookupCode(event.target.value)} placeholder="CB-XXXX-XXXX-XXXX" /></label>
          <label className="field">{useClover && cloverActive ? "Clover Terminal amount" : "External terminal amount"}<input value={externalTender} onChange={(event) => setExternalTender(event.target.value)} /></label>
          {useClover && cloverActive ? null : <label className="field">Approval code<input value={authCode} onChange={(event) => setAuthCode(event.target.value)} /></label>}
          {cloverActive ? (
            <label className="field span">
              <span>
                <input type="checkbox" checked={useClover} onChange={(event) => setUseClover(event.target.checked)} /> Clover Terminal
              </span>
            </label>
          ) : null}
        </div>
        {checkoutError ? <div className="banner">{checkoutError}</div> : null}
        <div className="toolbar">
          <button className="btn primary" type="button" onClick={() => void checkout()}>Capture sale</button>
          <button className="btn" type="button" onClick={() => setDrawerOpen(true)}>Gift Cards</button>
        </div>
        {receipt ? <p className="receipt-box">{receipt}</p> : null}
      </section>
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
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
